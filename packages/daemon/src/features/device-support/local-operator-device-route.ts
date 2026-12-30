import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

export interface LocalDeviceTaskManager {
  discover(): Promise<unknown>;
  diagnose?(body: unknown): unknown;
  prepare(body: unknown): unknown;
  get(id: string): unknown;
  approve(id: string, body: unknown): unknown;
}

export async function handleLocalOperatorDeviceRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  route: string,
  manager?: LocalDeviceTaskManager,
): Promise<boolean> {
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== "device-support" || parts[1] !== route) return false;
  try {
    if (!manager) throw new HttpError(404, "not_configured", "This device adapter has no configured operator target.");
    if (url.search) throw new HttpError(400, "invalid_request", "Device task routes accept no query parameters.");
    if (request.method === "POST" && parts.length === 3 && parts[2] === "discover") {
      const data = await readOperatorBody(request, 1024);
      if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length)
        throw new HttpError(400, "invalid_request", "Discovery uses the configured target.");
      writeJson(response, 200, await manager.discover());
    } else if (request.method === "POST" && parts.length === 3 && parts[2] === "diagnose" && manager.diagnose) {
      writeJson(response, 200, manager.diagnose(await readOperatorBody(request, 4096)));
    } else if (request.method === "POST" && parts.length === 3 && parts[2] === "tasks") {
      writeJson(response, 202, manager.prepare(await readOperatorBody(request, 4096)));
    } else if (request.method === "GET" && parts.length === 4 && parts[2] === "tasks") {
      writeJson(response, 200, manager.get(parts[3]!));
    } else if (request.method === "POST" && parts.length === 5 && parts[2] === "tasks" && parts[4] === "approve") {
      writeJson(response, 202, manager.approve(parts[3]!, await readOperatorBody(request, 4096)));
    } else throw new HttpError(404, "not_found", "Unknown device operation.");
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    writeJson(response, error.statusCode, { error: error.code, message: error.message });
  }
  return true;
}

async function readOperatorBody(request: IncomingMessage, maxBytes: number): Promise<unknown> {
  try {
    return await readJsonBody(request, maxBytes);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const tooLarge = error.message === `Request body exceeds ${maxBytes} bytes`;
    throw new HttpError(tooLarge ? 413 : 400, "invalid_request", "A bounded JSON request body is required.");
  }
}
