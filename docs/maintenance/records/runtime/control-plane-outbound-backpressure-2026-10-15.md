# A15: Control-plane SSE and RPC WebSocket outbound boundaries

Status: First real RED reserved; product fixes, fresh Daemon compilation, two complete matrices 68/68, public run broken chain 2/2,
Proximity 26/26 and Desktop source code input 340/340 are actually executed by Root. The final incremental independent review for those who have not implemented it has been closed.
No remaining frozen range has been confirmed P1/P2;`approved=false`, not yet merged;
These are not actual slow networks or macOS packaged GUI acceptance. See evidence `output/e6-20260928/a15-20261015/`。
Continuation of merged #547 `666da85f`(original implementation `2551b693`), do not reopen completed A14/B-007.

## True failure and scope

`writeSse` Currently, header/data is written in two times; ControlPlaneEventHub ignores write(false),
Continue clearing the application queue. RPC also moves the subscription queue into `ws.send`, there is no connection-level buffering and callback bounds.
Neither the 500 application queue limit nor the WebSocket inbound maxPayload constrains outbound buffering.

The first isolation of both cases actually failed, exit 1, zero skip/cancel/todo:
After the first write(false), it continues to be written seven times, for a total of eight times/976 bytes. It demonstrates protocol/backpressure behavior,
Not actual slow sockets, OOM, or end-to-end network reliability acceptance.
Original log `output/e6-20260928/a14-b007-20261015/a15-sse-first-red.log`，
SHA-256 `9af3b34187a9d10b9eba9f9014a96d4c992c3fd795273fd405ec175fcfb07fe0`。

After exposing WS upgrade/initialize/subscribe normal baseline, real Hub notification still calls send when buffer exceeds limit,
assertion `3 !== 2`;actual exit1, 0pass/1fail, zero cancel/skip/todo.
Test SHA `5b1a2bc6d2ebd5e6d6145535e5a14181f9b6e430b457de395ff319c687c6d95e`。
Direct tool output excerpt with bounds see `output/e6-20260928/a15-ws-first-red-20261015.md`；
This is a public RPC chain test of the controlled transport layer, no TCP/DB/model, no exposure to real slow sockets or GUI.

This group only creates outbound writers for Control-plane SSE and RPC WebSocket.
Other session SSEs only share the underlying encoding of the complete frame and do not secretly add to the asynchronous queue or change its end timing.
Does not change the model, approval, Run/Attempt, permissions or domain facts of the persistent cursor.

## module boundaries

| module | Responsibilities |
| --- | --- |
| shared/response.ts | Encode once, write the complete SSE frame once, retain Node boolean and return |
| shared/sse-stream-writer.ts (new) | response-level FIFO, UTF-8 byte budget, false/drain, deadline, end and cleanup |
| features/control-plane/events.ts | Subscriptions, replay/live/ready barriers, coalescing and enqueue bounds at all stages |
| features/control-plane/routes.ts | Header comment is also included in the same writer; request/response is closed and logged out |
| server/rpc-outbound.ts (new) | connection level single in-flight writer, callback, bufferedAmount, deadline, shutdown grace |
| server/rpc.ts | All response/error/control-plane/Run notifications are connected to the same writer; cancel the unsent subscription group |
| Desktop authored inventory/tests | Two new runtime inputs include frozen, source-only bundle, missing/changed byte rejection regressions |

Do not continue to stack the protocol state machine into the existing 629-line rpc.ts; do not add new services or database tables.

## SSE status and order

```text
open → write(false) → blocked → drain → open
  └──────── close/error/overflow/deadline ─────→ closed
```

write(false) The current complete frame has been accepted. It is not a failure to send and cannot be requeued or replayed.
No further writing is allowed during the blocked period; after draining, the frame will be resumed from the next unwritten frame.
replay、replay_ready, live, heartbeat and snapshot_required to access the same FIFO.
The replay objects within the upper bound are queued first, and ready is ranked after them; the live upper bound out-of-bounds events generated during the capture period are sequenced after ready.
Even if the last replay returns false, ready cannot cross the backpressure.
There is at most one pending heartbeat in the blocked period, and heartbeat cannot be used to cross the ready or refresh period.

Both provisional and active will check count/bytes immediately when they are added to the queue, and cannot only be checked during scheduled flush.
If the first header comment has been written(false), the writer must take over writableNeedDrain/writableLength;
Prioritize the comment itself to use the same writer to avoid bypasses at the entrance.

snapshot_required needs to be "queued into the control frame and ended in a bounded manner", which is distinguished from the immediate discard/disconnect of overload/error.
Normal end waits for the original queue to be processed, but cannot wait indefinitely for drain/finish.
Active close, request cancellation, error or out-of-bounds synchronization stop intake, unsubscription, clear pending and timer/listener,
The response is then closed in a bounded manner; late drain/timeout cannot resurrect the writer or write again.

## WebSocket full connection boundary

JSON-RPC response/error, subscription notifications and run notifications share a writer and total budget.
You cannot only protect the send of the control-plane, or allow multiple subscriptions to have quotas that are not bound by the total connection limit.
The queues of each subscription that have not been flushed are also included in the total number of connections, including the provisional/replay stage.

At most one frame has been handed to ws.send at a time; the next frame can only be continued after callback.
Send front-end encoded frame bytes, pending, in-flight and ws.bufferedAmount, allowing conservative double counting,
Does not rely on maxPayload which only protects inbound. The callback only represents the local writing, and does not represent the peer processing ACK.
Callback synchronization, lateness, error, send synchronization throw, and no callback must be handled explicitly;
Callback reentrancy cannot cause recursive infinite pumps or resurrection after shutdown.

unsubscribe cancels the subscription group that has not yet been sent, but does not cancel other groups or frames that have been handed to the socket.
To close, first synchronize the connection intake/logout of all subscriptions and clear pending/timers, and then start close handshake;
When grace expires, terminate, and late callback is not allowed to continue pumping.

## Default budget and guaranteed boundaries

- Single serialization frame: 128 KiB; does not truncate large Run facts, out-of-bounds disconnect this consumer.
- Retained pending/in-flight plus observable transmission buffer: 1 MiB; the upstream queue to be flushed must not be missed.
- blocked Fixed period: 5 seconds; subsequent input cannot extend the existing period.
- close grace: 1 second, then destroy/terminate; tests can inject shorter synonymous parameters.
- Existing event count/coalescing optimizations are preserved, but it is not byte/time bounded.

These bounds retain serialized content and observable buffers for this outbound lifecycle,
Does not declare JSON.stringify temporary allocations, any raw event objects, or the entire Daemon memory to be globally bounded.
After the transmission is interrupted, the client replays/snapshots the existing durable cursor; it does not forge consumption ACKs or advance the cursor on the server side.
Slow connections are not the reason for Run failure or cancellation, and the disconnection notification stream cannot abort Run, revoke permissions, or trigger redo real actions.
You may not discard /coalesce factual Run items or RPC responses and then pretend to have been delivered.
No additional slow will be sent when overloaded_client_disconnect is a prerequisite for cleanup.

## Verification order

1. SSE minimum two examples with public WS upgrade/initialize/subscribe chain one example real RED executed and retained without duplication.
2. According to the minimum complete implementation of the above state machine, the original RED is converted to GREEN, and the original assertion is not changed to eliminate the failure.
3. Cover drain/replay-ready/live/heartbeat/reentrancy, count/UTF-8 bytes/large frame, multi-subscription total,
   No drain/no callback deadlines, sync errors/callbacks, repeated closes, late events and timer/listener/queue cleanup.
4. Original complete Hub/API/RPC/Run notification proximity and Desktop source-only/rejection missing input regression, incremental independent review.
5. Real slow reader and packaged/macOS results are annotated separately; no synthetic responses or logic tests are used to simulate a real GUI.

There are no new pending product selections; specific Office review approval and packaged acceptance real client acceptance are still subsequent independent thresholds.
