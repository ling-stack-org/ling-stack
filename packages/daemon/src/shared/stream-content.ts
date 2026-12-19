import { closeSync, constants, createReadStream, fstatSync, openSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_ARTIFACT_RANGE_BYTES, MAX_ARTIFACT_TRANSFER_BYTES } from "../features/runs/artifacts.js";
import { setCorsHeaders, writeJson } from "./response.js";

export function streamContentFile(
  request: IncomingMessage,
  response: ServerResponse,
  artifactPath: string,
  contentType: string,
  media: boolean,
  disposition?: string,
): void {
  let fd: number | undefined = openSync(artifactPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) throw new Error("Artifact content is not a file.");
    const size = opened.size;
    if (!media && size > MAX_ARTIFACT_TRANSFER_BYTES) {
      writeJson(response, 413, {
        error: "artifact_transfer_budget_exceeded",
        message: `Artifact is ${size} bytes; request a range of at most ${MAX_ARTIFACT_RANGE_BYTES} bytes.`,
      });
      return;
    }

    const range = media && request.method === "GET" && request.headers["if-range"] === undefined
      ? parseMediaByteRange(request.headers.range, size)
      : undefined;
    if (range === null) {
      response.setHeader("Accept-Ranges", "bytes");
      response.setHeader("Content-Range", `bytes */${size}`);
      writeJson(response, 416, { error: "artifact_range_invalid", message: "Requested byte range is not satisfiable." });
      return;
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    setCorsHeaders(response);
    response.writeHead(range ? 206 : 200, {
      "Content-Type": contentType,
      "Content-Length": String(end - start + 1),
      ...(disposition ? { "Content-Disposition": disposition } : {}),
      ...(media ? { "Accept-Ranges": "bytes" } : {}),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      "X-Content-Type-Options": "nosniff",
    });
    if (size === 0 || request.method === "HEAD") {
      response.end();
      return;
    }
    const stream = createReadStream(artifactPath, { fd, start, end, highWaterMark: 64 * 1024 });
    fd = undefined;
    stream.once("error", () => response.destroy());
    response.once("close", () => stream.destroy());
    stream.pipe(response);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function parseMediaByteRange(header: string | undefined, size: number): { start: number; end: number } | null | undefined {
  // Native media players use a single range. Other range formats receive a full response.
  const match = header?.match(/^bytes=(\d*)-(\d*)$/iu);
  if (!match || (!match[1] && !match[2])) return undefined;
  if (size === 0) return null;
  if (!match[1]) {
    const length = Number(match[2]);
    return length > 0 ? { start: Math.max(0, size - length), end: size - 1 } : null;
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
