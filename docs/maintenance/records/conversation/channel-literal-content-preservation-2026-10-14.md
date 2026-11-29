# A10: Separation of file content and intent classification text

Status: Product, targeting and related proximity regression passed, Desktop input regression passed; awaiting final incremental independent review. Not Office/packaged GUI approved.
Scope is a deterministic path that explicitly turns off the channel intentSelector; does not replace the default model V2.

## Responsibilities

- `file-request-content.ts` Only parses the current request literal and Markdown code block, returning the original content, outside the fence/outside the content `instructionText`, or an undeterminable state; does not handle authorization, target paths, or workflow completion.
- The normalized text of selector is only used for classification, objective and natural language objective. The writer's dedicated content segment and Host exact QA must consume the same original content.
- When the content is clearly given in the current request but cannot be parsed safely, the existing structured clarification is used; it cannot fall back to the previous round of code or adjacent session content.
- All targets, participants, permissions, operation ownership and fan-in contracts remain unchanged.

## Byte and syntax boundaries

1. One LF/CRLF after the colon of explicit multi-line content belongs to the starting syntax; subsequent indentation, blank lines, tabs, inline spaces and CRLF are the content.
2. The fence opener line and closer marker belong to the grammar; the last line terminator of the content before the closer is retained, and the first and last blanks in the fence are not trimmed.
3. Verify that /handoff suffix only strips existing suffixed instructions outside of the suffix. The inside of the fence is similar `;QA verify…` The text is file bytes.
4. Existing inline requests maintain their syntax for whitespace handling; use explicit multiline/fences when precise leading and trailing whitespace is required.
5. recent is the same as thread code. Blocks are still selected according to the target/language. If it is not empty, it can be trimmed. The returned payload cannot be trimmed.
6. Unclosed fences, substantial content behind fences, or explicit empty content, clarification when uncertain, and no silent truncation or source replacement.
7. Command examples within literal are not execution instructions. Command materialization, verify intent, and budget exceptions read only `instructionText`;Bounded commands outside explicit fences are still processed as existing parsers and permissions.

## Validate budget and fail

Host exact QA maintains the original 512-character command limit, base64 generation with original content, and fixed comparer post-metering.
When the budget cannot be placed and there is no user-specific bounded verification command, it must be structured clarified/blocked;
It cannot be normalized and passed after shortening, required QA cannot be omitted, and it cannot be downgraded to only existence verification.
No new schemas, security exceptions, or execution permissions are added. Error fields follow the existing clarification validator.

## Exit evidence

- Canonical SQLite source, persistent Host plan, participant/source ownership, writer dedicated content segment and QA decoded original bytes are checked separately.
- Returns 0 for correct bytes and 1 for warped/flattened bytes from the same fixed Host Node argv; uses owned files, no shell, does not start real model or fake product writes.
- The original 29 complete focused, additional exception boundaries and affected complete adjacent actual pass; fidelity true RED, failure classification, fresh build, SHA and original log.
- New authored helper is incorporated into Desktop fixed inventory, missing digest/variable bytes/missing source must be rejected before execution; real esbuild metafile proves source-only source.
- Non-implementer reviews are eventually frozen and new SHA approvals are not inherited from existing input reviews. Actual cases of macOS packaged are individually accepted.

## This local actual result

- The final source code fresh Daemon TS build exit 0; the original 29 items, the additional 6 content boundaries and the 3 command boundaries passed at the same time of 38/38.
- In the end, the three affected complete files 324/324 passed; among the previous eight files, item 365, an old HTTP copywriting assertion failed, so the original log was retained and was not mixed and called 365 all green.
- Root complete Desktop authored/source-input returns 308/308, zero fail/cancel/skip. The 1198 workspace inputs of the real esbuild all come from source, and the nine workspace dist inputs are 0; new helpers with missing digest, variable bytes, and missing sources are all rejected before building.
- Native compilation and codesign only use explicit synthetic fixtures; these results are not actual Office packages, real models, or macOS GUI acceptance. Logs and SHA see `output/e6-20260928/a10-product-final-green-and-neighbors-20261014.md`、`a10-root-desktop-validation-20261014.md`。

There are currently no new unresolved product decisions. The actual results are subject to the final receipt of this group, and the design or preparation matrix will not be regarded as evidence of passing.
