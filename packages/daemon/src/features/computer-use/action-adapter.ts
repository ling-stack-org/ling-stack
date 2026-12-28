import {
  COMPUTER_LIMITS, COMPUTER_MUTATIONS, parseComputerActionRequest,
  type ComputerActionKind, type ComputerActionRequest, type ComputerActionVerification,
} from "@ling-stack/contracts";
import type { PiRunnerMcpToolCallResult } from "@ling-stack/runner-pi";
import { ComputerActionFailure, record, type Observation } from "./snapshot-cache.js";

export function isComputerMutation(name: string): name is ComputerActionKind {
  return COMPUTER_MUTATIONS.some(k => k === name);
}

export function computerToolSchema(name: string, schema: unknown): unknown {
  if (!isComputerMutation(name) || !record(schema)) return schema;
  const properties = record(schema.properties) ? { ...schema.properties } : {};
  delete properties.element_token;
  if (properties.element_index) properties.element_index = { type: "integer", minimum: 0,
    description: "Use only an element index from the latest Ling observation." };
  return { ...schema, properties: { ...properties,
    snapshotId: { type: "string", description: "Latest Ling snapshotId from get_window_state, or list_apps for app launch." },
    snapshotRevision: { type: "integer", minimum: 1, description: "Revision of that Ling observation." },
  }, required: [...new Set([...(Array.isArray(schema.required) ? schema.required : []), "snapshotId", "snapshotRevision"])] };
}

export function providerData(result: PiRunnerMcpToolCallResult): Record<string, unknown> {
  if (record(result.details)) {
    if (record(result.details.structuredContent)) return result.details.structuredContent;
    if (result.details.structuredContent === undefined && Object.keys(result.details).some(k => k !== "meta" && k !== "structuredContent")) {
      return result.details;
    }
  }
  for (const part of result.content) {
    if (part.type !== "text" || part.text.length > COMPUTER_LIMITS.providerText || !part.text.trimStart().startsWith("{")) continue;
    try {
      const parsed: unknown = JSON.parse(part.text);
      if (record(parsed)) return parsed;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return {};
}

export function prepareComputerAction(kind: ComputerActionKind, input: unknown, actionId: string,
  current?: Observation, approvalId?: string) {
  if (!record(input) || "element_token" in input || "approvalId" in input || "actionId" in input
    || "target_url_contains" in input || "cdp_port" in input || "windowIndex" in input
    || "target" in input || "window_index" in input || "elementIndex" in input
    || ("modifiers" in input && (kind !== "press_key" || !Array.isArray(input.modifiers)))
    || ("modifier" in input && (!Array.isArray(input.modifier) || input.modifier.length > COMPUTER_LIMITS.keys
      || !input.modifier.every(m => typeof m === "string" && /^(cmd|shift|option|alt|ctrl|fn)$/i.test(m))))
    || (kind !== "drag" && ["from_x", "from_y", "to_x", "to_y"].some(k => k in input))
    || (kind === "drag" && ("x" in input || "y" in input))) throw new ComputerActionFailure("invalid_request");
  const { snapshotId, snapshotRevision, ...args } = structuredClone(input);
  if (!current || current.snapshot.snapshotId !== snapshotId || current.snapshot.revision !== snapshotRevision) {
    throw new ComputerActionFailure("stale_observation");
  }
  const point = kind === "drag" ? { x: args.from_x, y: args.from_y }
    : "x" in args || "y" in args ? { x: args.x, y: args.y } : undefined;
  const request = parseComputerActionRequest({
    actionId, approvalId, snapshotId, snapshotRevision, target: current.snapshot.target,
    operation: { kind, point, elementIndex: args.element_index,
      to: kind === "drag" ? { x: args.to_x, y: args.to_y } : undefined,
      text: kind === "set_value" ? args.value : kind === "type_text" ? args.text : undefined,
      keys: kind === "press_key" ? [...(Array.isArray(args.modifiers) ? args.modifiers : []), args.key]
        : kind === "hotkey" ? args.keys : undefined,
      direction: kind === "scroll" ? args.direction : undefined },
  });
  if (!request || kind === "replay_trajectory") throw new ComputerActionFailure("invalid_request");
  if (["click","double_click","right_click","scroll","press_key","set_value","type_text","drag","hotkey","page","zoom"].includes(kind)) {
    if (!current.window || !current.pid) throw new ComputerActionFailure("stale_observation");
    args.pid ??= current.pid;
    if (kind !== "page") args.window_id ??= current.window;
  }
  return { request, args };
}

export function verifyComputerAction(request: ComputerActionRequest, output: Record<string, unknown>,
  before: Observation, after?: Observation): ComputerActionVerification {
  const op = request.operation;
  if (typeof op.text === "string" && typeof output.readback === "string") {
    return output.readback === op.text ? "verified" : "value_mismatch";
  }
  if (op.kind === "set_value" && op.elementIndex !== undefined && after && record(output.post_snapshot)) {
    const entry = before.elements.get(op.elementIndex);
    const next = after.elements.get(op.elementIndex);
    const rows = output.post_snapshot.elements;
    if (entry?.identity && next?.identity === entry.identity && Array.isArray(rows)) {
      const row = rows.slice(0, COMPUTER_LIMITS.elements).find(r => r?.element_index === next.nativeIndex);
      if (typeof row?.value === "string") return row.value === op.text ? "verified" : "value_mismatch";
    }
  }
  return output.verified === true && output.effect === "confirmed" ? "verified" : "unverified";
}
