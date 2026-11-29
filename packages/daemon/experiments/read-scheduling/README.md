# Background Read Scheduling Measurement

This is a disabled-by-default synthetic-load probe. It does not integrate with
production caching or request coalescing. It uses the real Daemon, SQLite, and
loopback HTTP. All workspaces, databases, and the Ling home live in an owned
temporary directory, and the Runner rejects model calls. Build the Daemon and its
dependencies first, then run it from this package:

```sh
node experiments/read-scheduling/measure.mjs --run-isolated-probe
```

The probe creates 48 history entries, reads `/conversations/:threadId` in the
foreground, and reads the pure list `/teammates` in the background. Each mode
runs 30 foreground reads. The stress modes also have four consumers that each
perform 30 background list reads. The second round reverses the mode order. On
exit, it stops the Daemon before cleaning up the owned workspace and home, while
retaining `report.json` in the temporary directory. Standard output also
includes the report and directory.

## Measured on 2026-10-29

macOS arm64, Node v24.22.1. The report UTC timestamp is
`2026-10-28T16:55:16.009Z`. The command exited 0 with 0 model calls. Each row
has 30 foreground requests. Each stress row has 120 background requests.

| Order | Mode | Foreground median ms | Foreground p95 ms | Background median ms | Background p95 ms |
| --- | --- | --- | --- | --- | --- |
| 1 | Foreground only | 2.86 | 3.53 | — | — |
| 2 | Four background consumers | 6.11 | 7.98 | 6.27 | 9.87 |
| 3 | Four background consumers | 5.81 | 7.47 | 5.84 | 10.11 |
| 4 | Foreground only | 2.48 | 2.85 | — | — |

The observed server-side peak from request listener through response
finish/close was 1 in every case. This is not the client concurrency, and it
cannot separate queuing before entering the listener. Client duration includes
transport, queuing, projection, and JSON parsing. Concurrent suites, the OS
cache, and the fixed sample size all affect the result. This report provides no
evidence of statistical significance or of the proportion of duplicate requests
from the real UI.

The report records the SHA-256 of the actual dist and probe. The original
`.gstack/tmp/design-parity-read-measure-recheck.json` is retained locally.
Subsequent source changes do not automatically inherit this candidate's
measurement result. One failed stub was missing `secretResolver.status`; its
logs are stored separately, and the failed result was not included in the table.

## Current Decision and Follow-up Conditions

The synthetic background load increased the duration of this set of foreground
requests, but it has not established a real user failure or equivalent reads
across consumers. Keep the existing single-owner serialization, pending merge,
and epoch validation. Do not enable global single-flight, caching, or a priority
queue. The next step is to record endpoint, source, owner, epoch, and duplicate
ratios in the actual UI, then decide whether to merge only equivalent background
pure-metadata reads.

A direct-message GET at `/teammates/:id/direct-messages` creates or retrieves a
thread and flushes governance notifications before reading the projection. It
cannot be classified as side-effect-free metadata based on the HTTP GET method.
Message ownership, independent timeout/cancellation, body pagination,
mutations, and SSE are also outside the default shared scope.
