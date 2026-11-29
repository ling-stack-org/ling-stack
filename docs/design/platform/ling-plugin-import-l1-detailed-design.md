# Ling plug-in L1 import detailed design (MCP/Skills/Commands)

## Status

Implementation status: L1 source/API/Web acceptance completed on 2026-11-10. The source readers, secret redaction, preview/apply routes, idempotency, uninstall cleanup, skill-source discovery, Claude command import, and import dialog are implemented and covered by daemon fixtures, core regression tests, and a Web E2E wizard flow. Real user-owned external files, live MCP connectivity, and packaged Desktop acceptance remain separate release checks; they are not prerequisites for this source/API L1 gate.

The scope converges to L1 (capability compatibility): **Any MCP server can access + data assets (MCP configuration, skills, commands) saved by users in dsh / Claude / Codex can be imported into Ling with one click**. This design is the L1 part of item ③④ of [Ling Product Backlog](ling-product-backlog.md). The input is an external comparison series scheme (`05-ling-import-and-adapter-plan.md`), and two inconsistencies with the code have been corrected based on the current repository situation (see §2.3, §6.3).**Explicitly not included in this design (L2/L3)**: PluginRuntimeAdapter abstraction, dsh code plug-in runtime, third-party SDK/plug-in market, `dsh-client-ui-*` rendering plug-in, plug-in automatic update.

## Related Docs

- [Plugin Manager](../integrations/plugin-manager.md) — Plug-in three-tier source model and approval boundaries
- [New local plug-in in plug-in management](../integrations/plugin-manager-add-local-plugin.md) — Existing "add plug-in" process (direct upstream of this design)
- [Ling Product To-Do List](ling-product-backlog.md) — Item ③ (Plug-in Market) ④ (MCP One-Click Connection)
- [Secrets and Keychain](secrets-keychain.md) — Key storage system
- [MCP Status Boundaries P2](mcp-status-boundaries-p2.md) — MCP status snapshot boundaries

## 1. Current baseline (reused, not reconstructed)

The import only does "data transfer + packaging". All the following capabilities have been implemented, and no single line of kernel code in the import has been changed:

| Existing capabilities | Location |
| --- | --- |
| Local plug-in creation (MCP server + plug-in record + contribution once, disabled by default) | `packages/daemon/src/features/plugins/create-local-plugin.ts:11` `createTrustedLocalMcpPlugin` |
| MCP transport type (including `secretEnvRefs` / `secretHeaderRefs` / `bearerTokenRef`) | `packages/core/src/mcp-types.ts:8-37` |
| Plugin enable/disable/check/audit | `managed_plugins` etc. 4 tables + `routes.ts` of `enable`/`disable`/`check` action |
| Skill source scanning (automatically detected `~/.codex/skills`, `~/.agents/skills`) | `packages/core/src/skill-source-sync.ts` (about 150-160 lines) |
| Skill frontmatter parsing (YAML `name`/`description`, the same format as Claude/dsh's `SKILL.md`) | `packages/core/src/skill-source-definition.ts:1` (`yaml`'s `parseDocument`) |
| `SkillSourceKind` 4-value extensible union | `packages/core/src/skill-types.ts:10-14`, `packages/contracts/src/skills.ts:65` |
| Skill source whitelist verification | `packages/daemon/src/features/skills/schemas.ts:1074` |
| Key composite parsing (env + macOS Keychain) | `packages/core/src/secrets.ts:50-141` (`@napi-rs/keyring`) |
| Parse dependencies | `smol-toml` 1.9.1 (daemon already exists, read Codex TOML), `yaml` ^2.9.0 (core already, read dsh YAML and frontmatter) |

## 2. Module design

Add new directory `packages/daemon/src/features/plugins/import/`, five files:

```text
import/
├── sources.ts        # Four readers that emit unified candidates
├── normalize.ts      # Normalization + fingerprint + deduplication/conflict classification
├── secret-policy.ts  # Secret detection, stripping, and secret-store persistence
├── apply.ts          # Preview/apply phases
└── report.ts         # Structured import report
```

### 2.1 Reader layer (`sources.ts`)

| reader id | source | shape |
| --- | --- | --- |
| `codex-config-toml` | `~/.codex/config.toml` | `[mcp_servers.<name>]`:`command`+`args`+`env`+`cwd` (stdio), or `url` + `[mcp_servers.<name>.http_headers]` (HTTP); comes with `startup_timeout_sec`, `enabled` |
| `claude-user-json` | `~/.claude.json` | Top-level `mcpServers` (global) + `projects.<path>.mcpServers` (distinguished by project, name plus project short name) |
| `claude-plugin-mcp` | `<plugin>/.mcp.json` in the installed Claude plug-in directory | `{"mcpServers": {name: {...}}}`, OAuth can be embedded (`client_id`/`client_secret`/`callback_port`) |
| `dsh-cordis-patch` | `~/.dsh/cordis.patch.yml` | `insert` of the `name: "@deepseek-ai/dsh-mcp-client"` entry in the list `config` (`serverName`/`transport`/`command`/`args`/`env`/`headers`) |

Unified output:

```ts
export interface ImportCandidate {
  readonly source: "codex-config-toml" | "claude-user-json" | "claude-plugin-mcp" | "dsh-cordis-patch";
  readonly name: string;                    // Server name from the source
  readonly displayName: string;             // Human-readable name (default = name)
  readonly transport: McpServerTransport;   // Secrets stripped; see §3
  readonly fingerprint: string;             // sha256(canonical(transport))
  readonly warnings: readonly string[];     // Parser degradation notes
}
```

rule:

- Each reader is independently fault-tolerant: if a single parsing fails, only the entry will be skipped and a warning will be recorded, **it will not fail as a whole**.
- Codex entries for `enabled: false` are imported as usual but remain disabled; sources without this field are disabled by default (consistent with existing `createTrustedLocalMcpPlugin`).
- The reader does nothing, only reads the text.

### 2.2 Normalization and conflict classification (`normalize.ts`)

fingerprint: `sha256(JSON.stringify(transport, sorted keys, stripped secret-ref values))`. The ref name participates in the fingerprint, but the key value pointed to by ref does not participate.

| Situation | Judgment | Behavior |
| --- | --- | --- |
| The same fingerprint already exists in any MCP server | `unchanged` | Preview marked "Already exists", apply is not checked by default |
| New name + new configuration | `new` | Importable |
| Same name but different fingerprint | `conflict` | Keep both sides: New entry displayName plus source suffix (such as `stitch (from Codex)`), user can choose or not |
| The entry with the same name on the Ling side is manually created by the user | `manual-exists` | The import does not overwrite, only the report prompt; consistent with the MANUAL semantics of `plugin-manager-add-local-plugin.md` |
| Repeatedly import the same source | Idempotent | fingerprint hits all `unchanged` → apply returns all `skipped` and does not generate duplicate plug-ins |

### 2.3 Plug-in ID and source tracing (an amendment to Plan No. 05)

05 The plan proposes to use `trusted-local:imported:<source>:<name>` as the id. In the actual code, the id of `createTrustedLocalMcpPlugin` is `trusted-local:${mcpServerId}` (generated by daemon). Changing it will affect the plug-in kernel. This design **maintains the status quo of id generation**, and traces the source in two places:

- descriptor `description` fixed write `Imported from <source> (<name>)`;
- When apply, write a `type: "import"` event to `managed_plugin_events`, data contains `{source, name, fingerprint}`.

`createTrustedLocalMcpPlugin` signature remains unchanged.

### 2.4 Key stripping (`secret-policy.ts`, security key)

For each key value of `env` / `headers`:

1. **Judgment**: The key name matches `key|token|secret|password|bearer` (case-insensitive) and the value length is ≥ 20, or the value has high entropy characteristics → regarded as a key.
2. **Stripping**: The value is not written to the transport; it is written to the Ling secret store, and only `secretEnvRefs` / `secretHeaderRefs` (key name → secret ref) is left on the transport. In the same way as OAuth's `client_secret`, `client_id` is a public identifier and can be retained.
3. **Unable to determine but the shape is suspicious** → Leave the field name and value blank, preview the mark `needsInput`, and fill it in the MCP settings page after applying.
4. **Preview and report will never return plain text**, only the last 4 digits (such as `sk-…9vTw`) will be displayed.
5. Report statistics `secretsMigrated` / `secretsNeedsInput`; disable "select all with one click" when both are non-0.

The judgment and stripping logic must have independent single tests. The fixture uses desensitized samples to assert that "the stripped transport JSON and report do not contain any plaintext key values."

### 2.5 preview/apply (`apply.ts` + routing + schema)

`routes.ts` adds two new ones (using the existing route action distribution mode), `schemas.ts` adds two new request body verifications:

```http
POST /plugins/import/preview?cwd=...
{ "source": "codex-config-toml" }
→ {
  "candidates": [{
    "name": "stitch", "displayName": "stitch",
    "transport": { "...": "redacted" },
    "status": "new" | "unchanged" | "conflict" | "manual-exists",
    "secrets": [{ "field": "X-Goog-Api-Key", "masked": "…9vTw", "needsInput": false }],
    "warnings": []
  }]
}

POST /plugins/import/apply?cwd=...
{ "source": "codex-config-toml", "names": ["stitch", "cua_driver"] }
→ {
  "imported": [{ "name": "stitch", "pluginId": "trusted-local:mcp_xxx", "mcpServerId": "mcp_xxx" }],
  "skipped": [{ "name": "cua_driver", "reason": "unchanged" }],
  "secretsMigrated": 1, "secretsNeedsInput": 0,
  "degradations": []
}
```

Semantics:

- **Import must not be a one-click override**: only `names` checked by the user is applied.
- apply internally calls `createTrustedLocalMcpPlugin` (keep the default disabled), and then automatically executes the existing `check` action once for the pluginId; connection failure is directly marked in the report without blocking other entries.
- Both preview and apply only read source files and write Ling-side data, and do not execute any commands in the source.

### 2.6 Skill import (4 changes, about 25 lines)

| # | File | Change |
| --- | --- | --- |
| 1 | `packages/core/src/skill-types.ts:10` | `SkillSourceKind` combined with `"claude-skill-directory" \| "dsh-skill-directory"` |
| 2 | `packages/contracts/src/skills.ts:65` | Add two values synchronously |
| 3 | `packages/core/src/skill-source-sync.ts` | `includeDetectedRoots` branch plus two sets of probes: `~/.claude/skills` (claude), `~/.dsh/skills` and `<workspace>/.dsh/skills` (dsh), the same shape as the existing codex branch |
| 4 | `packages/daemon/src/features/skills/schemas.ts:1074` | Add two values to the whitelist array |

Zero changes to the parser: `SKILL.md` of the three companies are all YAML frontmatter + Markdown, and `parseSkillFrontMatter` is directly available. Directories whose frontmatter is missing `name` or whose parsing fails are skipped according to existing invalid source rules and marked in the scan results.

### 2.7 Command import

| Ecology | Form | Processing |
| --- | --- | --- |
| Claude | `~/.claude/commands/<name>.md`, supports `$ARGUMENTS` / `$1` / `` !`bash` `` / `@path` | Imported as `manual-markdown` Skills; `$ARGUMENTS`/`$1`/`@path` Leave as is |
| dsh | `ctx.commands.register` (code registration) | **Delay**: Only the built-in command prompt words can be manually sorted, and no automatic reading will be done |

Downgrade rules: `` !`bash` `` The inline execution semantics are **not restored** in Ling - converted into text that "prompts the model to call the bash tool to execute equivalent commands", and is marked item by item in the import report `degradations`. The skill library is the first choice for placement (reusing the scan chain of §2.6); if a slash entry is needed later, it will be mapped to `composer-slash-intents.ts`, which will not be done in this issue.

### 2.8 Web UI(`ImportWizard.tsx`)

`apps/web/src/features/plugins/` Added a new import wizard and added an "Import" entry at the top of the plug-in page (side by side with "Add plug-in"). Four steps:

1. **Select source**: Four source cards, automatically marked with the ecology detected by the machine ("Discovered" will be displayed if the file exists, otherwise it will be grayed out).
2. **Preview**: Candidate table - name, transport summary (command or URL), status logo (new/existing/conflicting), key column only shows the last 4 digits and `needsInput` flag, downgrade annotation. `unchanged` is not checked by default.
3. **Apply**: Only the checked options are submitted; duplicate submissions are disabled while in progress.
4. **Report**: Number of successful imports, skip reasons, `secretsMigrated`/`secretsNeedsInput`, downgrade details, failed check results and "Go to MCP settings to repair" link.

The table contract inherits the row height and alignment constraints of `plugin-manager-add-local-plugin.md` (58–64px, fixed-width columns, main operation display text).

## 3. Data and persistence

- **No new table**. Plug-in/MCP server/contribution uses the existing `createTrustedLocalMcpPlugin` drop link; import traceability and uses `managed_plugin_events`.
- Skill import has no persistence: the claude/dsh skill source is "directory as source", which has the same semantics as the codex source, and is scanned on demand by the existing Effective Skill read model.
- The source file content is not stored in the database; the report is returned in the response and the clear text is not persisted.

## 4. Test plan

| Group | Assertion point |
| --- | --- |
| Reader single test ×4 | True shape fixture (Codex TOML with `http_headers`, Claude JSON with project-level servers, plug-in `.mcp.json` with OAuth, dsh YAML with insert list); bad lines skipped and warnings correct |
| fingerprint / deduplication | Same fingerprint as `unchanged`; same name but different configuration as `conflict`; duplicate apply all `skipped` |
| Key stripping | Key name/entropy judgment hit; transport and report JSON full text does not contain plaintext value; `secretEnvRefs` is generated correctly; `needsInput` branch |
| apply integration | `createTrustedLocalMcpPlugin` on fake store is called in disabled state; automatic check failure does not block remaining entries |
| Skill source | Added 2 new sourceKind whitelists; `~/.claude/skills`, `~/.dsh/skills` detect and generate candidate root |
| Command import | `` !`bash` `` degrades text generation and `degradations` is not empty; `$ARGUMENTS` remains |
| Web E2E | Four-step wizard; preview page has no clear text key (DOM assertion) |

Verify command:

```bash
corepack pnpm --filter @ling-stack/core test
corepack pnpm --filter @ling-stack/daemon test
corepack pnpm --filter @ling-stack/web typecheck
corepack pnpm typecheck
git diff --check
```

## 5. Scheduling

| Week | Content | Delivery |
| --- | --- | --- |
| W1 | Four readers + normalization + key stripping + preview routing + single test | Three MCP configurations can be previewed (CLI/interface layer available) |
| W2 | apply + ImportWizard UI + Skill Source Extension + Command Import + E2E | Users can complete the import from the plug-in page |

Estimated scale: About 1,100 lines added (including testing), and about 5 lines modified.

## 6. Acceptance Checklist

- [x] Preview `[mcp_servers.*]` from the Codex configuration, check the import box to generate a disabled trusted-local MCP (daemon API fixture has been overwritten)
- [x] Preview the insert entry of `dsh-mcp-client` from dsh `cordis.patch.yml` (daemon API fixture has overridden it)
- [x] Preview the global + project two levels from `~/.claude.json` (daemon API fixture has been covered)
- [x] The plaintext key is stripped to the secret store, and only the last 4 bits are visible in the preview and report (normalize/API fixture has been covered)
- [x] Repeatedly import all `skipped` from the same source, no duplicate plug-ins (API fixture has been covered)
- [x] Uninstall after import, MCP server/contribution/event link is cleaned according to existing logic (daemon API fixture has been overwritten)
- [x] `~/.claude/skills/` and `~/.dsh/skills/` have been connected to synchronizable skill source detection (core skill-source-sync regression has been covered)
- [x] Claude `commands/*.md` can be imported, `` !`bash` `` is correctly downgraded and marked (daemon API fixture has been overridden)
- [x] The existing plug-ins/skill tests are all green, and the `createTrustedLocalMcpPlugin` signature remains unchanged.

Current evidence entries: `packages/daemon/test/plugin-import-api.test.mjs`, `packages/daemon/test/plugin-import-normalize.test.mjs`, `packages/daemon/test/plugin-manager-api.test.mjs`, `packages/daemon/test/skill-import-preview-api.test.mjs`, `packages/core/test/skill-source-sync.test.mjs`, `apps/web/e2e/plugins.spec.ts`. This evidence completes L1's source code/API/Web acceptance; real external configurations, running MCP sessions, and packaged Desktops still fall within the release acceptance boundary.

### 6.1 Evidence of acceptance (2026-11-10)

- `corepack pnpm --filter @ling-stack/daemon exec node --test --test-concurrency=1 test/plugin-import-api.test.mjs test/plugin-import-normalize.test.mjs`: Passed 16/16.
- `corepack pnpm --filter @ling-stack/daemon exec node --test --test-concurrency=1 test/plugin-manager-api.test.mjs`: Passed 13/13.
- `corepack pnpm --filter @ling-stack/daemon exec node --test --test-concurrency=1 test/skill-import-preview-api.test.mjs`: 2/2 passed.
- `corepack pnpm --filter @ling-stack/core exec node --test test/skill-source-sync.test.mjs`: Passed 16/16.
- `corepack pnpm --filter @ling-stack/web typecheck:e2e`: Passed.
- `corepack pnpm --filter @ling-stack/web exec playwright test e2e/plugins.spec.ts --grep 'imports a plugin through the four-step wizard'`: 1/1 passed; verify the four steps of source selection, preview, application, and report, and the page does not echo the last value of the key.

## 7. Risks and Mitigations

| Risk | Mitigation |
| --- | --- |
| Source format drifts with versions (Codex TOML / dsh YAML) | Reader fault tolerance: parsing failure is only skipped and reported, not failed overall; fixture locks known shapes |
| Key leakage into logs, the database, or reports | The five §2.4 rules, full-text assertion tests, and non-persistent reports prevent plaintext leakage |
| Users mistake import for enablement | Imported artifacts remain disabled by default; the report and wizard state that they must be enabled and assigned tools |
| The server cannot be started after importing (the command does not exist, the path is invalid) | Automatically check after apply, and failures are marked in the report and wizard, with MCP setting link attached |
