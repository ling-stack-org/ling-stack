import type { IncomingMessage, ServerResponse } from "node:http";
import { DeviceConformanceError, DeviceContextManagerError, DeviceFabricRuntimeError, DeviceFabricStoreError, DeviceTaskGraphError, DeviceTaskGraphStoreError } from "@ling-stack/core";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { parseGraphReview, type RegisterReadGraphs } from "./register-read-graphs.js";
import { RegisterReadGraphTraceError } from "./register-read-graph-trace.js";

const prefix = "/device-support/register-read-graphs";

export async function handleRegisterReadGraphRoute(
  request: IncomingMessage, response: ServerResponse, url: URL, host?: RegisterReadGraphs,
): Promise<boolean> {
  if (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/")) return false;
  try {
    if (!host) throw new HttpError(503, "graph_host_unavailable", "The local register graph executor is unavailable.");
    const segments = url.pathname.slice(prefix.length).split("/").filter(Boolean).map(value => {
      try { return decodeURIComponent(value); }
      catch (cause) { throw new URIError("Malformed graph path", { cause }); }
    });
    if (!segments.length && request.method === "POST") {
      const review = parseGraphReview(await readJsonBody(request, 512 * 1024));
      writeJson(response, 200, { graph: host.create(review) });
    } else if (segments.length === 3 && segments[0] === "targets" && ["inspect", "bind"].includes(segments[2]!) && request.method === "POST") {
      const body = await readJsonBody(request, 2048);
      if (typeof body !== "object" || body === null || Object.keys(body).length !== 1 || !("expectedConnectionRevision" in body)
        || typeof body.expectedConnectionRevision !== "string" || !body.expectedConnectionRevision.trim()) {
        throw new HttpError(400, "invalid_revision", "The current catalog connection revision is required.");
      }
      writeJson(response, 200, await host.inspect(segments[1]!, body.expectedConnectionRevision, segments[2] === "bind"));
    } else if (segments.length === 1 && request.method === "GET") {
      writeJson(response, 200, { graph: host.get(segments[0]!) });
    } else if (segments.length === 2 && segments[1] === "trace" && request.method === "GET") {
      writeJson(response, 200, { events: host.trace(segments[0]!) });
    } else if (segments.length === 2 && segments[1] === "conformance" && request.method === "GET") {
      writeJson(response, 200, { report: host.conformance(segments[0]!) });
    } else if (segments.length === 2 && segments[1] === "dispatch" && request.method === "POST") {
      writeJson(response, 200, await host.dispatch(segments[0]!));
    } else {
      throw new HttpError(404, "not_found", "Unknown register read graph operation.");
    }
  } catch (error) {
    if (error instanceof HttpError) writeJson(response, error.statusCode, { error: error.code, message: error.message });
    else if (error instanceof URIError) writeJson(response, 400, { error: "invalid_path", message: error.message });
    else if (error instanceof DeviceContextManagerError || error instanceof DeviceFabricRuntimeError
      || error instanceof DeviceFabricStoreError || error instanceof DeviceTaskGraphError || error instanceof DeviceTaskGraphStoreError) {
      writeJson(response, error.code === "not_found" ? 404 : 409, { error: error.code, message: error.message });
    } else if (error instanceof DeviceConformanceError) {
      writeJson(response, error.code === "not_found" ? 404 : 409, { error: error.code, message: error.message });
    } else if (error instanceof RegisterReadGraphTraceError) {
      writeJson(response, 409, { error: error.code, message: error.message });
    } else throw error;
  }
  return true;
}
