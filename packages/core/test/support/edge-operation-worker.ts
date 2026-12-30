import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { isEdgeRuntimeOperationRequestV1 } from "@ling-stack/contracts";
import type { EdgeRuntimeOperationRequestV1, EdgeRuntimeOperationStatusV1 } from "@ling-stack/contracts";

const pending = new Map<string, EdgeRuntimeOperationRequestV1>();
let executions = 0;
let cancellations = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const request: unknown = JSON.parse(line);
  assert.ok(isEdgeRuntimeOperationRequestV1(request));
  const { operationId } = request;
  function reply(status: EdgeRuntimeOperationStatusV1) {
    process.stdout.write(JSON.stringify({ operationId, status, result: { executions, cancellations } }) + "\n");
  }
  if (request.kind === "observe") {
    reply("completed");
  } else if (request.kind === "execute") {
    executions++;
    pending.set(operationId, request);
  } else {
    assert.equal(request.kind, "cancel");
    const original = pending.get(operationId);
    assert.ok(original);
    assert.deepEqual(request, { ...original, kind: "cancel", payload: { operationId } });
    cancellations++;
    if (original.payload === "exit") process.exit(7);
    if (original.payload === "rejected") {
      reply("rejected");
    } else if (original.payload === "completed") {
      reply("completed");
      reply("cancelled");
    } else {
      reply("cancelled");
      if (original.payload === "cancelled") reply("completed");
    }
  }
}
