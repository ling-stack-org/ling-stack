# C01/C05 Actual evidence of independent prototype

Date: 2026-10-29. Corresponds to [Design reference list](codex-claude-borrowing-matrix-2026-10-28.md)
C01/C05; both are closed by default and not connected to production, and the existing permissions, execution and storage authorities will not be changed.
This is a record of this experiment and does not replace the product acceptance of the owning plan.

## C01: Connection life cycle

The source code is in `packages/daemon/experiments/mcp-reuse/`. Generation pool 8/8 passed the single test,
Make ten consecutive calls each to the local stdio and Streamable HTTP composition services using the actual MCP SDK:

| Transport | Mode | Number of connections | median ms | p95 ms |
| --- | --- | --- | --- | --- |
| stdio | establish connection per call | 10 | 72.18 | 82.75 |
| stdio | prototype reuse | 1 | 0.17 | 71.04 |
| HTTP | Connection established per call | 10 | 2.23 | 18.03 |
| HTTP | Prototype reuse | 1 | 0.47 | 1.52 |

Measurements include the first handshake; stdio's ten-tail distribution still includes the first boot. Fixed sequence, stand-alone, local
Synthetic load only proves that the connection cost can be reused, but does not prove the real user benefits. 11 own stdio
All processes have exited and the HTTP server has been closed. Heap delta contains GC noise and cannot be used as RSS comparison.

Actual measurement source code SHA-256:

- `generation-pool.mjs`: `e19867e5eeffd508420c0af0249ae9b1176c21b08972618948eabf7b307c7f20`
- `fixture-server.mjs`: `d6f2b8adc1e2e1946a4a0c7b842d7ab6b66b597506859ef2ff1d56b5fc2e77fb`
- `measure.mjs`: `960579ee86609089d60126923b6ae7bfd36e919e110daad0ea7506b92b824ca6`

Keep local `.gstack/tmp/design-parity-mcp-pool-unit-recheck.log` with
`.gstack/tmp/design-parity-mcp-measure.json`. guards are simulated, real Host
transport/send fencing, per-call admission/result certification, and certification rotation have not yet been accepted.
So continue to produce `withMcpClient` for every call to connect/close.

## C05: Minimum RAM guest

The source code is in `packages/daemon/experiments/vm-isolation/`, reproduction method and fixed image pin
See the directory README. Actual platform macOS arm64, 1 CPU / 512 MiB, no network card, disk or
socket device, only explicit read-only input and writable output.

Two real Virtualization.framework startup passes:

- Normal path: input is allowed to be readable; read-only and write-only are rejected; unshared canary and out-of-bounds symlink are not readable;
  Guest only has lo; fixed output generation and recycling; Host input/canary unchanged; symlink and path
  The traversal export is rejected; after receiving the guest result, ACK is received, and normal poweroff is observed again.
- Cancel path: request stop after ready, actually receive stopped callback, and no task result is generated.
- Normal path guest ready is 257.95 ms, stopped is 267.75 ms; cancel path ready
  is 257.15 ms, stop requested is 466.17 ms, and stopped is 467.61 ms.

This is just two minimum guests, not a cold-boot distribution, tool compatibility, or native sandbox comparison.
Network allowlist, persistent recovery after crash, production Host RPC/admission/Runner, RSS/disk
Neither measurement nor signature issuance has been completed.

Actual source code SHA-256:

- `probe.swift`: `6f404947f327a448017c3680e1d5c986d8a9b2fe342764d6007ce346f19793b1`
- `ling-init.sh`: `894fb74c23d33c98fe74f7b945576a6a180cbd16ead7c30232f78636ddb5c3bf`
- `run-probe.mjs`: `c40f93e8a83e8f495c82057563c6efe2954a3a826169cb481a4232be6895ae5e`
- `entitlements.plist`: `915e2b39357ecf8d211dc7fac43195c9cdcf55a0a1ecdbf931c116a4eac421f3`

Preserve local `.gstack/tmp/design-parity-vm-report-final.json` and script print evidence
Table of contents. Initially, the busybox applet was missing, the result was a race condition with poweroff, and the serial port CRLF was parsed three times.
Failures remain unchanged; eventual success is attributed only to subsequent source code with Host ACK.
