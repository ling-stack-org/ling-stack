import { createHash } from "node:crypto";

export function deviceGraphFingerprint(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

/** Preserves the short wire identity where the delimiter identifies a unique graph/node pair. */
export function deviceGraphActionId(graphId: string, nodeId: string): string {
  const legacy = `${graphId}:${nodeId}`;
  return !graphId.includes(":") && !nodeId.includes(":") && legacy.length <= 249
    ? legacy : `graph.${deviceGraphFingerprint([graphId, nodeId])}`;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
}
