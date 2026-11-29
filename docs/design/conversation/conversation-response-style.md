# Shared conversation reply specifications

Status: 2026-10-01 The Host prompt assembly of the new Run has been connected, 85 related regressions and 3 items
The real model use case passed; the final native client screenshot has been read back for verification. For verification scope and limitations, see
`../../output/e6-20260928/response-style-20261001/README.md`.

## goals and boundaries

Ordinary conversations, teammate private chats, channel master Agents and delegated sub-Agents use the same set of adaptive narratives
Standard, it is not mandatory that every reply becomes a list or acceptance report. Short conclusions default to natural paragraphs; independent and juxtaposed
Use lists only for key points; use numbers for sequential steps or options for the user to choose from. Format clearly requested by the user,
Detailedness, code blocks, and JSON will be retained first, and rules for automatically rewriting Markdown based on the number of items will not be added.

Execution procedures, final answers, atomic tool facts, and file change cards remain layered. Final answer explains the result
and true validation, without mechanical repetition of every read, edit, success command, exit 0 or per file +/−.
When it is necessary to explain the reasons for changes, reproduce problems, handover tasks, or users require detailed commands, it is still necessary to
Details and document citations. Failed, partial, blocked, approval/Q&A, unverified and substantial risk cannot
Hidden or rewritten as a success due to simplicity and specification. Model narratives are not a substitute for tool/host evidence.

No changes to renderer, CSS, historical text, tool parameters, file contents, or machine-only JSON
Generate entry. Normal Markdown lists are parsed and copied as usual.

## Open Source Codex Basis

This time, the fixed source code version was directly checked according to user requirements.
`6996cde697b228fbf5695ce855b2498c5c668795`
[gpt-5.2-codex_prompt.md](https://github.com/openai/codex/blob/6996cde697b228fbf5695ce855b2498c5c668795/codex-rs/core/gpt-5.2-codex_prompt.md).
The reference is only used as an external design basis and is not an execution instruction of Ling:

> Formatting should make results easy to scan, but not feel mechanical.
>
> Use structure only when it helps scanability.
>
> Adaptation: ... casual one-offs → plain sentences, no headers/bullets.
>
> Bullets: ... merge related points ...

The same version of `protocol/src/prompts/base_instructions/default.md` also provides for simple confirmation
You can skip reformatting and don't itemize bullets for trivial details. There is no desktop renderer or "the number of items reaches
A fixed threshold "changes the list" to be treated as a published capability; it does not copy all header/bullet restrictions of the CLI.
The official document states that the MCP connection is unreachable in this round; the above conclusion comes from the actual open source prompt read.

## Access and recovery

- Single pure module: `packages/daemon/src/shared/conversation-response-style.ts`.
- `features/runs/orchestrator.ts` Before preparing a new execution input, compare this guidance with
  The appendSystemPrompt of profile, skill, and memory are merged once; these sources are not replaced.
- All sessions and delegated execution have shared this Host entry, and four copies of the prompt are not copied separately.
  External runners also receive the same options, but whether the specific model is followed still needs to be tested.
- Guidance enters the actual SDK prepared input, fingerprint and Run requestSnapshot,
  You can trace the actual feeding content instead of just changing the unused UI copy.
- Accepted/frozen run inputs continue to be restored as is and will not be rebuilt upon restart, approval or question and answer restoration.
  New version. Preserving accepted evidence is not "compatible with old UI" or reinterpreting history.
- Merging does not modify the caller-owned array, accurately removes duplicates, and does not rely on text keywords to guess user intentions.

## Verification standards

Pure canonical regression covers short narratives/legal lists/explicit format requests/exception evidence/structured data boundaries;
The actual Pi SDK and Host dispatch return cover the unified injection, placement, deduplication and
Restore the original snapshot. Channel real delegation portal verification role profile retention and sharing specification feeding.
prompt text testing is not model output acceptance; whether real responses naturally require new model execution,
It cannot be proven by reopening old history. The model specification does not guarantee that all responses will not appear in the list.

There are no pending product selections at this time; no recovery acceptance or other independent backlogs will be extended to the total packaged acceptance/evaluation.
