import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceContextManager,
  DeviceContextManagerError,
  DeviceContextRunnerError,
} from "@ling-stack/core";
import {
  isDeviceCapabilitySnapshotV1,
  isDeviceContextRuntimeHandoffV1,
  isDeviceContextInputV1,
  isDeviceGraphProposalV1,
  isDeviceObservationV1,
  isDevicePlaybookDefinitionV1,
  type DeviceContextInputV1,
  type DeviceContextModelBindingV1,
  type DeviceContextPackV1,
  type DeviceContextPlanJournalV1,
  type DevicePlaybookEvaluationInputV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/context";
const MAX_BODY_BYTES = 512 * 1024;

/** Durable bounded context and graph proposal routes. */
export async function handleDeviceContextRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: DeviceContextManager,
  runModelPlan?: (
    pack: DeviceContextPackV1,
    planId: string,
    presetId: string,
    trace?: Pick<DeviceContextModelBindingV1, "conversationId" | "modelTurnId" | "resourceId">,
  ) => Promise<DeviceContextPlanJournalV1>,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "context") return false;
    if (segments.length === 2 && request.method === "POST") {
      const input = parseContextInput(await readJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 201, { pack: manager.build(input) });
      return true;
    }
    if (segments.length === 3 && segments[2] !== "rebuild" && request.method === "GET") {
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", `Context pack is not available: ${segments[2]}`);
      writeJson(response, 200, { pack });
      return true;
    }
    if (segments.length === 5 && segments[3] === "proposals" && request.method === "GET") {
      const proposal = manager.store.readProposal(segments[4]!);
      if (!proposal || proposal.contextPackId !== segments[2]) throw new HttpError(404, "not_found", "Graph proposal is unavailable.");
      writeJson(response, 200, { proposal });
      return true;
    }
    if (segments.length === 4 && segments[2] === "plans" && request.method === "GET") {
      const plan = manager.store.readPlan(segments[3]!);
      if (!plan) throw new HttpError(404, "not_found", `Context plan is not available: ${segments[3]}`);
      writeJson(response, 200, { plan });
      return true;
    }
    if (segments.length === 5 && segments[2] === "plans" && segments[4] === "handoff" && request.method === "POST") {
      const plan = manager.store.readPlan(segments[3]!);
      if (!plan) throw new HttpError(404, "not_found", `Context plan is not available: ${segments[3]}`);
      const body = parseRecord(await readJsonBody(request, 16 * 1024));
      if (Object.keys(body).some(key => !["handoffId", "sourceRuntimeId", "targetRuntimeId", "createdAt", "expiresAt"].includes(key))
        || typeof body.handoffId !== "string" || typeof body.sourceRuntimeId !== "string"
        || typeof body.targetRuntimeId !== "string" || typeof body.createdAt !== "string" || typeof body.expiresAt !== "string") {
        throw new HttpError(400, "invalid_handoff", "handoffId, runtime ids, createdAt, and expiresAt are required");
      }
      const handoff = manager.exportRuntimeHandoff({
        handoffId: body.handoffId,
        sourceRuntimeId: body.sourceRuntimeId,
        targetRuntimeId: body.targetRuntimeId,
        planId: plan.planId,
        createdAt: body.createdAt,
        expiresAt: body.expiresAt,
      });
      writeJson(response, 201, { handoff });
      return true;
    }
    if (segments.length === 4 && segments[2] === "handoff" && segments[3] === "import" && request.method === "POST") {
      const body = parseRecord(await readJsonBody(request, 512 * 1024));
      if (Object.keys(body).some(key => !["handoff", "runtimeId", "now"].includes(key))
        || !isDeviceContextRuntimeHandoffV1(body.handoff)
        || typeof body.runtimeId !== "string" || typeof body.now !== "string") {
        throw new HttpError(400, "invalid_handoff", "handoff, runtimeId, and now are required");
      }
      const plan = manager.importRuntimeHandoff(body.handoff, body.runtimeId, body.now);
      writeJson(response, 200, { plan });
      return true;
    }
    if (segments.length === 4 && segments[3] === "rebuild" && request.method === "POST") {
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", `Context pack is not available: ${segments[2]}`);
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      const provider = body.provider;
      const revision = body.revision;
      if (provider !== "model" && provider !== "local_playbook") throw new HttpError(400, "invalid_provider", "provider is invalid");
      if (typeof revision !== "string" || revision.length === 0) throw new HttpError(400, "invalid_revision", "revision is required");
      writeJson(response, 200, { pack: manager.rebuild(pack, provider, revision) });
      return true;
    }
    if (segments.length === 4 && segments[3] === "fallback" && request.method === "POST") {
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", `Context pack is not available: ${segments[2]}`);
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      if (typeof body.modelAvailable !== "boolean") throw new HttpError(400, "invalid_fallback", "modelAvailable is required");
      const provider = manager.fallback(pack, body.modelAvailable, typeof body.localPlaybookId === "string" ? body.localPlaybookId : undefined);
      writeJson(response, 200, { provider });
      return true;
    }
    if (segments.length === 4 && segments[3] === "proposal" && request.method === "POST") {
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", `Context pack is not available: ${segments[2]}`);
      const proposal = await readJsonBody(request, MAX_BODY_BYTES);
      if (!isDeviceGraphProposalV1(proposal)) throw new HttpError(400, "invalid_proposal", "graph proposal is invalid");
      writeJson(response, 201, { proposal: manager.acceptProposal(proposal, pack) });
      return true;
    }
    if (segments.length === 4 && segments[3] === "model-plan" && request.method === "POST") {
      if (!runModelPlan) throw new HttpError(503, "unavailable", "The model planning runner is unavailable.");
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", "Context pack is unavailable.");
      const body = parseRecord(await readJsonBody(request, 4096));
      if (Object.keys(body).some(key => !["planId", "providerPresetId", "conversationId", "modelTurnId", "resourceId"].includes(key))
        || typeof body.planId !== "string" || !body.planId.trim() || body.planId.length > 512
        || typeof body.providerPresetId !== "string" || !body.providerPresetId.trim() || body.providerPresetId.length > 256
        || !optionalTraceId(body.conversationId) || !optionalTraceId(body.modelTurnId) || !optionalTraceId(body.resourceId)) {
        throw new HttpError(400, "invalid_plan", "Supply a planId and a configured providerPresetId.");
      }
      const trace = body.conversationId === undefined && body.modelTurnId === undefined && body.resourceId === undefined
        ? undefined
        : { ...(body.conversationId === undefined ? {} : { conversationId: body.conversationId }),
          ...(body.modelTurnId === undefined ? {} : { modelTurnId: body.modelTurnId }),
          ...(body.resourceId === undefined ? {} : { resourceId: body.resourceId }) };
      writeJson(response, 200, { plan: await runModelPlan(pack, body.planId, body.providerPresetId, trace) });
      return true;
    }
    if (segments.length === 4 && segments[3] === "local-playbook" && request.method === "POST") {
      const pack = manager.store.readPack(segments[2]!);
      if (!pack) throw new HttpError(404, "not_found", `Context pack is not available: ${segments[2]}`);
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      if (typeof body.planId !== "string" || body.planId.length === 0 || typeof body.inputDigest !== "string" || body.inputDigest.length === 0) {
        throw new HttpError(400, "invalid_plan", "planId and inputDigest are required");
      }
      const input = parsePlaybookInput(body.input);
      writeJson(response, 201, { plan: manager.runLocalPlaybook(pack, body.planId, input, body.inputDigest, input.now) });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No context route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceContextManagerError
        ? contextErrorStatus(error.code)
        : error instanceof DeviceContextRunnerError && error.code === "plan_conflict" ? 409 : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceContextManagerError || error instanceof DeviceContextRunnerError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parseContextInput(value: unknown): DeviceContextInputV1 {
  if (!isDeviceContextInputV1(value)) throw new HttpError(400, "invalid_context", "context input is invalid");
  return value;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "invalid_request", "request must be an object");
  return value as Record<string, unknown>;
}

function optionalTraceId(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 256);
}

function parsePlaybookInput(value: unknown): DevicePlaybookEvaluationInputV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "invalid_playbook", "input is required");
  const candidate = value as Record<string, unknown>;
  if (!isDevicePlaybookDefinitionV1(candidate.definition)
    || typeof candidate.targetDeviceId !== "string"
    || typeof candidate.targetDeviceKind !== "string"
    || (candidate.targetProfileId !== undefined && typeof candidate.targetProfileId !== "string")
    || !isDeviceCapabilitySnapshotV1(candidate.capabilitySnapshot)
    || !Array.isArray(candidate.observations) || !candidate.observations.every(isDeviceObservationV1)
    || typeof candidate.now !== "string" || typeof candidate.modelAvailable !== "boolean") {
    throw new HttpError(400, "invalid_playbook", "local playbook input is invalid");
  }
  return candidate as unknown as DevicePlaybookEvaluationInputV1;
}

function contextErrorStatus(code: DeviceContextManagerError["code"]): number {
  if (code === "budget_exceeded") return 413;
  if (code === "invalid_proposal" || code === "plan_conflict") return 409;
  if (code === "not_found") return 404;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
