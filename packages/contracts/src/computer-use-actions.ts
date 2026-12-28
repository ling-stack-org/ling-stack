import type { ComputerUsePreviewDescriptorReference } from "./computer-use.js";

export const COMPUTER_LIMITS = Object.freeze({
  id: 128, elements: 512, tree: 32_768, text: 8_192, index: 2_147_483_647,
  coordinate: 100_000, keys: 6, diff: 64, token: 256, providerText: 262_144,
});

export interface ComputerTargetReference {
  readonly applicationId?: string;
  readonly windowId?: string;
  readonly windowIndex?: number;
}

export interface ComputerTreeDiff {
  readonly added: readonly number[];
  readonly removed: readonly number[];
  readonly changed: readonly number[];
  readonly truncated: boolean;
}

export interface ComputerTreeTruncation {
  readonly omittedElements: number;
  readonly treeTruncated: boolean;
}

export interface ComputerObservationSnapshot {
  readonly snapshotId: string;
  readonly revision: number;
  readonly target: ComputerTargetReference;
  readonly tree: string;
  readonly elementCount: number;
  readonly elementIndexes: readonly number[];
  readonly focusedElementIndex?: number;
  readonly disabledElementIndexes?: readonly number[];
  readonly screenshot?: ComputerUsePreviewDescriptorReference;
  readonly treeDiff?: ComputerTreeDiff;
  readonly truncation?: ComputerTreeTruncation;
}

export const COMPUTER_MUTATIONS = [
  "click", "double_click", "right_click", "set_value", "type_text", "press_key", "hotkey",
  "scroll", "drag", "move_cursor", "page", "bring_to_front", "launch_app", "kill_app",
  "set_agent_cursor_enabled", "set_agent_cursor_motion", "set_agent_cursor_style",
  "set_config", "start_recording", "stop_recording", "start_session", "end_session", "zoom", "replay_trajectory",
] as const;

export type ComputerActionKind = typeof COMPUTER_MUTATIONS[number];
export interface ComputerPoint { readonly x: number; readonly y: number }
export interface ComputerActionOperation {
  readonly kind: ComputerActionKind;
  readonly elementIndex?: number;
  readonly point?: ComputerPoint;
  readonly to?: ComputerPoint;
  readonly text?: string;
  readonly keys?: readonly string[];
  readonly direction?: "left" | "right" | "up" | "down";
}

export interface ComputerActionRequest {
  readonly actionId: string;
  readonly snapshotId: string;
  readonly snapshotRevision: number;
  readonly target: ComputerTargetReference;
  readonly operation: ComputerActionOperation;
  readonly approvalId?: string;
}

export const COMPUTER_ACTION_ERRORS = [
  "invalid_request", "stale_observation", "element_not_found", "approval_revoked", "authority_rotated",
  "cua_desktop_lease_unavailable", "cua_desktop_lease_stale", "cua_driver_workspace_mismatch",
  "locked_control_denied", "provider_error", "action_in_progress",
] as const;

export interface ComputerActionError { readonly code: typeof COMPUTER_ACTION_ERRORS[number] }
export type ComputerActionVerification = "verified" | "unverified" | "value_mismatch" | "rejected";

/** The only action fields permitted on preview and control-plane streams. */
export interface ComputerActionEvidence {
  readonly schemaVersion: 1;
  readonly actionId: string;
  readonly auditId: string;
  readonly accepted: boolean;
  readonly verification: ComputerActionVerification;
  readonly delivery?: "foreground" | "background";
  readonly error?: ComputerActionError;
  readonly treeDiff?: ComputerTreeDiff;
}

export interface ComputerActionReceipt extends ComputerActionEvidence {
  readonly snapshot?: ComputerObservationSnapshot;
}

function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function id(v: unknown): v is string {
  return typeof v === "string" && v.length <= COMPUTER_LIMITS.id && /^[\w.:-]+$/u.test(v);
}

function index(v: unknown, max: number = COMPUTER_LIMITS.index): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
}

function indexes(v: unknown, max: number = COMPUTER_LIMITS.elements): v is number[] {
  return Array.isArray(v) && v.length <= max && v.every(n => index(n)) && new Set(v).size === v.length;
}

function target(v: unknown): ComputerTargetReference | undefined {
  if (!record(v) || "window_id" in v || "window_index" in v || (v.applicationId !== undefined && !id(v.applicationId))
    || (v.windowId !== undefined && (!id(v.windowId) || /^\d+$/.test(v.windowId) || v.windowIndex !== undefined))
    || (v.windowIndex !== undefined && !index(v.windowIndex))
    || (!v.applicationId && !v.windowId && v.windowIndex === undefined)) return;
  return {
    ...(v.applicationId ? { applicationId: v.applicationId } : {}),
    ...(v.windowId ? { windowId: v.windowId } : {}),
    ...(v.windowIndex !== undefined ? { windowIndex: v.windowIndex } : {}),
  };
}

function diff(v: unknown): ComputerTreeDiff | undefined {
  if (!record(v) || typeof v.truncated !== "boolean" || !indexes(v.added, COMPUTER_LIMITS.diff)
    || !indexes(v.removed, COMPUTER_LIMITS.diff) || !indexes(v.changed, COMPUTER_LIMITS.diff)) return;
  if (!indexes([...v.added, ...v.removed, ...v.changed], COMPUTER_LIMITS.diff)) return;
  return { added: [...v.added], removed: [...v.removed], changed: [...v.changed], truncated: v.truncated };
}

export function parseComputerObservationSnapshot(v: unknown): ComputerObservationSnapshot | undefined {
  if (!record(v) || !id(v.snapshotId) || !index(v.revision) || !v.revision
    || typeof v.tree !== "string" || v.tree.length > COMPUTER_LIMITS.tree
    || !indexes(v.elementIndexes) || v.elementCount !== v.elementIndexes.length) return;
  const ref = target(v.target);
  const ids = new Set(v.elementIndexes);
  const d = diff(v.treeDiff);
  const t = v.truncation;
  const s = v.screenshot;
  if (!ref || (v.treeDiff !== undefined && !d)
    || (v.focusedElementIndex !== undefined && (!index(v.focusedElementIndex) || !ids.has(v.focusedElementIndex)))
    || (v.disabledElementIndexes !== undefined && (!indexes(v.disabledElementIndexes) || !v.disabledElementIndexes.every(i => ids.has(i))))) return;
  let truncation: ComputerTreeTruncation | undefined;
  if (t !== undefined) {
    if (!record(t) || !index(t.omittedElements) || typeof t.treeTruncated !== "boolean") return;
    truncation = { omittedElements: t.omittedElements, treeTruncated: t.treeTruncated };
  }
  let screenshot: ComputerUsePreviewDescriptorReference | undefined;
  if (s !== undefined) {
    if (!record(s) || !id(s.descriptorId) || !index(s.revision) || typeof s.cursorAvailable !== "boolean"
      || (s.aspectRatio !== undefined && (typeof s.aspectRatio !== "number" || !(s.aspectRatio > 0 && s.aspectRatio <= 100)))) return;
    screenshot = { descriptorId: s.descriptorId, revision: s.revision, cursorAvailable: s.cursorAvailable,
      ...(s.aspectRatio === undefined ? {} : { aspectRatio: s.aspectRatio }) };
  }
  return { snapshotId: v.snapshotId, revision: v.revision, target: ref, tree: v.tree,
    elementCount: ids.size, elementIndexes: [...ids],
    ...(v.focusedElementIndex === undefined ? {} : { focusedElementIndex: v.focusedElementIndex }),
    ...(v.disabledElementIndexes ? { disabledElementIndexes: [...v.disabledElementIndexes] } : {}),
    ...(screenshot ? { screenshot } : {}), ...(d ? { treeDiff: d } : {}), ...(truncation ? { truncation } : {}) };
}

function point(v: unknown): ComputerPoint | undefined {
  const valid = (n: unknown): n is number => typeof n === "number" && Math.abs(n) <= COMPUTER_LIMITS.coordinate;
  if (record(v) && valid(v.x) && valid(v.y)) return { x: v.x, y: v.y };
}

function operation(v: unknown): ComputerActionOperation | undefined {
  if (!record(v) || Object.keys(v).some(k => !["kind", "elementIndex", "point", "to", "text", "keys", "direction"].includes(k))
    || typeof v.kind !== "string" || !COMPUTER_MUTATIONS.some(k => k === v.kind)) return;
  const kind = v.kind as ComputerActionKind;
  const p = point(v.point);
  const to = point(v.to);
  const i = v.elementIndex;
  if ((v.point !== undefined && !p) || (v.to !== undefined && !to)
    || (i !== undefined && (!index(i) || p || !["click","right_click","double_click","set_value","press_key","scroll","type_text"].includes(kind)))
    || (p && !["click","right_click","double_click","press_key","hotkey","scroll","type_text","drag","move_cursor"].includes(kind))
    || (kind === "drag" ? !p || !to : !!to)
    || (["click","right_click","double_click"].includes(kind) && !p && i === undefined)
    || (kind === "move_cursor" && !p) || (kind === "set_value" && i === undefined)) return;
  const text = v.text;
  if (kind === "type_text" || kind === "set_value") {
    if (typeof text !== "string" || text.length > COMPUTER_LIMITS.text || text.includes("\0")) return;
  } else if (text !== undefined) return;
  const keys = v.keys;
  if (kind === "press_key" || kind === "hotkey") {
    if (!Array.isArray(keys) || keys.length < (kind === "hotkey" ? 2 : 1) || keys.length > COMPUTER_LIMITS.keys
      || !keys.every(k => typeof k === "string" && /^[a-zA-Z0-9_+-]{1,32}$/.test(k))
      || !keys.slice(0, -1).every(k => /^(cmd|command|ctrl|control|alt|option|shift|fn|win|meta)$/i.test(k))
      || (kind === "hotkey" && /^(cmd|command|ctrl|control|alt|option|shift|fn|win|meta)$/i.test(keys.at(-1)))
      || new Set(keys.map(k => k.toLowerCase())).size !== keys.length) return;
  } else if (keys !== undefined) return;
  const direction = v.direction;
  if (kind === "scroll" ? !["up","down","left","right"].some(d => d === direction) : direction !== undefined) return;
  return { kind, ...(i !== undefined ? { elementIndex: i } : {}), ...(p ? { point: p } : {}), ...(to ? { to } : {}),
    ...(typeof text === "string" ? { text } : {}), ...(Array.isArray(keys) ? { keys: [...keys] } : {}),
    ...(direction ? { direction: direction as ComputerActionOperation["direction"] } : {}) };
}

export function parseComputerActionRequest(v: unknown): ComputerActionRequest | undefined {
  if (!record(v) || !id(v.actionId) || !id(v.snapshotId) || !index(v.snapshotRevision) || !v.snapshotRevision
    || (v.approvalId !== undefined && !id(v.approvalId))) return;
  const ref = target(v.target);
  const op = operation(v.operation);
  if (ref && op) return { actionId: v.actionId, snapshotId: v.snapshotId, snapshotRevision: v.snapshotRevision,
    target: ref, operation: op, ...(v.approvalId ? { approvalId: v.approvalId } : {}) };
}

export function parseComputerActionEvidence(v: unknown): ComputerActionEvidence | undefined {
  if (!record(v) || v.schemaVersion !== 1 || !id(v.actionId) || !id(v.auditId) || typeof v.accepted !== "boolean"
    || (v.delivery !== undefined && v.delivery !== "foreground" && v.delivery !== "background")) return;
  const d = diff(v.treeDiff);
  if (v.treeDiff !== undefined && !d) return;
  const base = { schemaVersion: 1 as const, actionId: v.actionId, auditId: v.auditId, ...(d ? { treeDiff: d } : {}) };
  if (!v.accepted) {
    if (!record(v.error) || v.verification !== "rejected" || v.delivery !== undefined) return;
    const code = v.error.code;
    const known = COMPUTER_ACTION_ERRORS.find(c => c === code);
    if (known) return { ...base, accepted: false, verification: "rejected", error: { code: known } };
    return;
  }
  if (v.error !== undefined || (v.verification !== "verified" && v.verification !== "unverified" && v.verification !== "value_mismatch")) return;
  return { ...base, accepted: true, verification: v.verification, ...(v.delivery ? { delivery: v.delivery } : {}) };
}

export function parseComputerActionReceipt(v: unknown): ComputerActionReceipt | undefined {
  const evidence = parseComputerActionEvidence(v);
  if (!evidence || !record(v)) return;
  if (v.snapshot === undefined) return evidence;
  const snapshot = parseComputerObservationSnapshot(v.snapshot);
  if (snapshot && evidence.accepted) return { ...evidence, snapshot };
}
