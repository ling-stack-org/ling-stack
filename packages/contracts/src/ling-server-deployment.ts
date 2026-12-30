/**
 * Deployment profile for the Ling Server control and relay plane.
 *
 * This is a configuration contract. It does not establish that a database,
 * TLS listener, TURN service, or worker pool is running.
 */
export const LING_SERVER_DEPLOYMENT_PROFILE_VERSION_V1 = 1 as const;

export const LING_SERVER_DEPLOYMENT_MODES_V1 = ["single_node", "scaled"] as const;
export type LingServerDeploymentModeV1 = (typeof LING_SERVER_DEPLOYMENT_MODES_V1)[number];

export const LING_SERVER_STATE_BACKENDS_V1 = ["sqlite", "postgresql"] as const;
export type LingServerStateBackendV1 = (typeof LING_SERVER_STATE_BACKENDS_V1)[number];

export interface LingServerDeploymentProfileV1 {
  readonly version: typeof LING_SERVER_DEPLOYMENT_PROFILE_VERSION_V1;
  readonly profileId: string;
  readonly mode: LingServerDeploymentModeV1;
  readonly stateBackend: LingServerStateBackendV1;
  readonly controlWorkers: {
    readonly replicas: number;
    readonly stateless: true;
    readonly sessionAffinity: "none";
  };
  readonly relayWorkers: {
    readonly replicas: number;
    readonly affinity: "route_id";
    readonly drainTimeoutMs: number;
  };
  readonly tls: {
    readonly required: true;
    readonly certificateRef: string;
  };
  readonly turn: {
    readonly enabled: boolean;
    readonly credentialIssuerRef?: string;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 256): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const isSafePositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

export function isLingServerDeploymentProfileV1(value: unknown): value is LingServerDeploymentProfileV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "version", "profileId", "mode", "stateBackend", "controlWorkers", "relayWorkers", "tls", "turn",
  ])) return false;
  if (value.version !== LING_SERVER_DEPLOYMENT_PROFILE_VERSION_V1
    || !isText(value.profileId)
    || (value.mode !== "single_node" && value.mode !== "scaled")
    || (value.stateBackend !== "sqlite" && value.stateBackend !== "postgresql")
    || !isRecord(value.controlWorkers)
    || !hasOnly(value.controlWorkers, ["replicas", "stateless", "sessionAffinity"])
    || !isSafePositiveInteger(value.controlWorkers.replicas)
    || value.controlWorkers.stateless !== true
    || value.controlWorkers.sessionAffinity !== "none"
    || !isRecord(value.relayWorkers)
    || !hasOnly(value.relayWorkers, ["replicas", "affinity", "drainTimeoutMs"])
    || !isSafePositiveInteger(value.relayWorkers.replicas)
    || value.relayWorkers.affinity !== "route_id"
    || !isSafePositiveInteger(value.relayWorkers.drainTimeoutMs)
    || !isRecord(value.tls)
    || !hasOnly(value.tls, ["required", "certificateRef"])
    || value.tls.required !== true
    || !isText(value.tls.certificateRef)
    || !isRecord(value.turn)
    || !hasOnly(value.turn, ["enabled", "credentialIssuerRef"])
    || typeof value.turn.enabled !== "boolean"
    || (value.turn.enabled && !isText(value.turn.credentialIssuerRef))
    || (!value.turn.enabled && value.turn.credentialIssuerRef !== undefined)) return false;

  if (value.mode === "single_node") {
    return value.stateBackend === "sqlite"
      && value.controlWorkers.replicas === 1
      && value.relayWorkers.replicas === 1;
  }
  return value.stateBackend === "postgresql"
    && value.controlWorkers.replicas >= 2
    && value.relayWorkers.replicas >= 2;
}
