# Provider Security Diagnostics and SDK Retry Facts

## Confirmed Gaps and Boundaries

The H2 native growth task saves six valid compression checkpoints, followed by assistant stopReason=error.
Pi originally discarded the SDK retry lifecycle and replaced the original error text with a single universal text; therefore the old Run
Cannot distinguish between request errors, timeouts, throttling, or other failures. Complementary diagnosis cannot retroactively generate facts that did not exist in the old history.

This implementation checks the AgentSessionEvent and agent-session.js of Pi SDK **0.84.4** during historical verification; the current runner-pi has been unified to 1.1.0.
pi-ai error-body.js and retry.js, do not re-research the frozen Codex/UI design.

## Modules and sources of truth

- Runner: `provider-error-diagnostic.ts` Extracts only allowed list classification, basis, HTTP status and exact error code.
  The status string prefix is based on `sdk_error_marker` and cannot pretend to capture the original HTTP response.
  Unknown error reserved `unknown/unclassified`; do not read or output text, stack, model input.
- Contracts: `provider-diagnostics.ts` is the type and validation boundary of Host/public.
  Runner maintains the existing independent structural port; Daemon integrates regression to verify that the actual SDK projection is compatible with the Host contract.
  Reject extra, hidden, symbol, inherited fields, and accessors; no arbitrary string passthrough.
- Translator: Only projects scheduled/attempt_start/settled of the real SDK, does not create or start retries.
- Adapter: On final failure, only the latest assistant final state will be taken. Previously recovered errors cannot cause Run to fail;
  safe diagnostic follows the actual terminal provider error to run_error.
  User cancellation, Host boundary failure, or cleanup failure do not borrow the previous provider diagnosis.
- Host: appendExecutionEvent/fencing/terminal guard of the same Attempt continues to be valid;
  provider_retry is populated with attemptId by Host, and the SDK's retryAttempt is not accepted to impersonate Host Attempt.

## new events

`provider_retry` / `policyVersion=pi_sdk_retry_v1`:

- scheduled: assistant or summarization scope, retryAttempt, maxRetryAttempts, delayMs, safe diagnostic.
- assistant settled: real SDK success/failed/cancelled; not task completion, tool evidence or TerminalReport.
- summarization attempt_start: compaction or branch_summary; compaction reserved reason.
- summarization settled: **No outcome**, the SDK does not provide it; actual success must be demonstrated by compaction_end and Host seal.

Allow list categories include authentication, permission_denied, invalid_request, context_limit, rate_limited,
quota_exhausted, provider_unavailable, timeout, network, cancelled, unknown.
Classification is for diagnostic purposes only and does not serve as a basis for retry eligibility, permissions, reinstatement access, or operational success.

## invariants

No increase in retry budget, no new session service or SQLite table, no changes to provider bindings, permissions and API keys.
Do not replay tools, do not modify old failed runs, existing TerminalReports, historical events or data.
Duration formats and R03 partial acceptance are not reimplemented or retested.

## Verification and current completion threshold

Nine new tests were added that all failed before implementation, covering missing diagnosis, missing retry and missing contract verification.
Native isolation of real SDK and real Adapter transport verification: success, exhaustion, backoff cancellation, completed tool
It is only executed once, the final state is not overwritten by old errors, cancellation does not bring error diagnosis, and the private text does not enter the public event.
Host isolation SQLite verification: actual read tool, unique Attempt ownership, cancellation/lateness fence, final state safe diagnosis.
These are native integration tests, not packaged GUI or real relay long task passes.

See `output/e6-20260928/H2/provider-diagnostics-20261002/README.md` for the latest implementation/access control records.
H2 new package/new unique case still needs independent acceptance; the reason for the original failed Run is still unknown, and the total packaged acceptance goal remains active.
There are no new product decisions in this slice; pending are full gates, new packages, and real model/UI evidence, not permission selection.
