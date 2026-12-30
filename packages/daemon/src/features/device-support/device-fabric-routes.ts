import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceFabricRemoteProjection,
  DeviceFabricRemoteProjectionError,
} from "@ling-stack/core";
import { isDeviceFabricRuntimeSnapshotV1 } from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { writeJson } from "../../shared/response.js";
import { readJsonBody } from "../../shared/request.js";

const ROUTE_PREFIX = "/device-support/fabric";

/** Handles owner-scoped Fabric projections and authenticated runtime snapshot ingest. */
export async function handleDeviceFabricProjectionRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  projection: DeviceFabricRemoteProjection,
  authorizeIngest?: (sourceRuntimeId: string, ownerScope: string, authorization: string | undefined) => boolean,
): Promise<boolean> {
  if ((request.method !== "GET" && request.method !== "POST")
    || (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`))) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "fabric") return false;
    const ownerScope = readOwnerScope(url);
    if (request.method === "POST" && segments.length === 3 && segments[2] === "ingest") {
      if (!authorizeIngest) throw new HttpError(404, "not_configured", "Fabric snapshot ingest is not configured.");
      const body = await readJsonBody(request, 4 * 1024 * 1024);
      if (!isDeviceFabricRuntimeSnapshotV1(body)) {
        throw new HttpError(400, "invalid_snapshot", "A valid device Fabric runtime snapshot is required.");
      }
      if (body.ownerScope !== ownerScope
        || !authorizeIngest(body.sourceRuntimeId, body.ownerScope, request.headers.authorization)) {
        throw new HttpError(403, "snapshot_forbidden", "The source runtime and owner scope are not authorized.");
      }
      const status = projection.ingest(body);
      writeJson(response, 200, { status, sourceRuntimeId: body.sourceRuntimeId, ownerScope: body.ownerScope, sourceRevision: body.sourceRevision });
      return true;
    }
    if (segments.length === 2) {
      writeJson(response, 200, projection.list(ownerScope));
      return true;
    }
    if (segments.length === 4 && segments[2] === "identities") {
      const snapshot = projection.list(ownerScope);
      writeJson(response, 200, {
        schemaVersion: "1.0",
        projection: "device_fabric_remote_device",
        ownerScope,
        generatedAt: snapshot.generatedAt,
        revision: snapshot.revision,
        device: snapshot.devices.find((candidate) => candidate.identity.id === segments[3])
          ?? projection.get(ownerScope, segments[3]!),
      });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No device Fabric route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceFabricRemoteProjectionError
        ? error.code === "not_found" ? 404 : 400
        : error && typeof error === "object" && ("code" in error)
          && ((error as { code?: unknown }).code === "snapshot_stale" || (error as { code?: unknown }).code === "snapshot_conflict")
          ? 409
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceFabricRemoteProjectionError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function readOwnerScope(url: URL): string {
  const ownerScope = url.searchParams.get("ownerScope");
  if (!ownerScope || ownerScope.trim().length === 0 || ownerScope.length > 512) {
    throw new HttpError(400, "invalid_owner_scope", "ownerScope query parameter is required");
  }
  return ownerScope;
}

function decodeSegments(pathname: string): string[] | undefined {
  const segments = pathname.split("/").filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return undefined;
    }
  });
  return segments.every((segment): segment is string => segment !== undefined) ? segments : undefined;
}
