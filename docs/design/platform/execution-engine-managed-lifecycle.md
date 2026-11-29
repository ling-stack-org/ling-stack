# Execution engine hosting life cycle solution and implementation plan

Date: 2026-10-27. Status: **The plan has been finalized and is pending implementation**.

Source: User Review Dialogue (Analysis of DeepSeek desktop plugins `@deepseek-ai/dsh-subagent-codex` / `-claude-code` versus OpenClaw `extensions/codex` managed binaries). After this article is finalized, the implementation and acceptance of engine installation/upgrade shall be subject to this article; if there are any discrepancies in the previous verbal plan, this article shall prevail.

## 1. Background and current situation issues

Currently, adding external execution engines (Codex / Claude Code / Kimi / OpenClaw) requires users to install the corresponding CLI first, and then manually fill in `executablePath` in the settings. The threshold falls on "whether the user can use the command line", which is inconsistent with product positioning.

Comparative evidence:

- OpenClaw's codex plug-in directly enters `@openai/codex@0.133.0` into the plug-in (`managed-binary.ts` parses the executable file from the plug-in's own node_modules, and the lower compatibility limit is `0.125.0`). Users install the plug-in to obtain the engine, and the upgrade is released with the host.
- DeepSeek's sub-agent plug-in only installs the communication glue layer and parses the user's existing CLI (`Production resolves codex from PATH`) from PATH during runtime. The engine itself still needs to be pre-installed by the user.

We use OpenClaw-style hosting as the main line, and also absorb the two paths of "automatically identifying existing installations" and "managing in place after authorization".

## 2. Goals and Principles

Target experience: Open the engine settings → Automatically identify installed ones and prompt to enable → One-click managed installation for uninstalled ones → Prompt and one-click upgrade when the official new version is released (can be rolled back). The entire process does not require the user to touch the command line.

in principle:

1. Existing fail-closed probes (realpath, executable, version, sha256, digest fingerprint) are not relaxed due to source changes.
2. Ling only has write permissions for copies in its own directory (`~/.ling-stack/engines/`); the user's global environment can only be managed in situ after explicit authorization once.
3. All downloads must go through https, nailed version, and sha256 verification before being placed on the disk. If it fails, no semi-finished products will be left.
4. There is a protocol contract between the engine and Ling (such as the codex app-server protocol version), and the upgrade is subject to the compatibility range card. If it exceeds the verified range, no upgrade will be prompted.
5. Authorization and upgrade are fully certified, revocable, and rollable.

## 3. Scheme design

### 3.1 Engine source third gear

| Source | File executablePath | Upgrade Control | Description |
|---|---|---|---|
| Hosted installation | Within the hosting directory | Ling has full authority | Default path, zero threshold for newbies |
| Scanning identification + one-time authorization | Original user path | Ling local management (within authorization scope) | One-click takeover of installed users |
| Manually specify/deny authorization | User-specified path | No management, read-only detection | Completely preserve status quo |

Default behavior: When an installed engine is scanned, a one-time authorization pop-up window will be displayed (see 3.4). If the user allows it, it will be included in Ling's local management; if the user refuses, it will remain read-only and will not be disturbed again.

### 3.2 Automatic scanning and recognition

When opening the engine settings page or creating a new file, the daemon performs a read-only scan:

- PATH parsing (`which`/`where` equivalent)
- Common installation locations: npm global prefix, Homebrew (`/opt/homebrew/bin`, `/usr/local/bin`), `~/.local/bin`, Windows common locations
- Default command list for each engine: codex/claude/kimi/openclaw

Run an existing installation probe immediately after scanning; the results are displayed on the engine card ("Codex 0.147.0 (/opt/homebrew/bin/codex) detected"). If the version is lower than the lower compatibility limit, "Old Version" will be displayed instead of "Enabled". The scan results do not constitute activation, and activation requires the user to click to confirm.

### 3.3 Hosted installation

Directory convention: `~/.ling-stack/engines/<engineId>/<version>/` (follows the user root directory of `resolveUserConfigPaths`).

Process: Download the nailed version of the npm package (https) → sha256 verification → Unzip to a temporary directory → Atomic rename and place → Detection → Write/update the engine file to point to the managed executable file → The login process remains the same (reusing the existing native-login browser/device code).

State machine: `not_installed → downloading → verifying → installed`, if failed, `failed` (can be retried), the old version directory is retained for rollback during upgrade.

Each engine installation source (review one by one before implementation):

| Engine | Installation Source | Remarks |
|---|---|---|
| Codex | npm `@openai/codex` (currently 0.164.0) | Platform binaries automatically selected with optionalDependencies |
| Claude Code | npm `@anthropic-ai/claude-code` (currently 2.1.311) | Same as above |
| OpenClaw | npm `openclaw` (currently 2026.10.7) | Gateway form, requires existing openclaw-acp configuration item |
| Kimi | **Non-npm distribution, installation source to be verified** | The existing implementation copies the native executable file; P1 does not support managed installation, and the card displays manual guidance |

### 3.4 One-time authorized takeover (in-situ management)

Key points of the authorization pop-up copy: `<engine> <version>` (`<path>`) detected; allow Ling to manage this installation? Authorization scope: Automatically detect and perform upgrades. The authorization record is placed on disk (authorization time, engine, path, current version, scope, authorizer), which is visible in the settings and can be revoked.

After authorization, Ling can be upgraded in place: identify the installation source (Homebrew / npm global / other) → execute the corresponding upgrade command (`brew upgrade <formula>` / `npm i -g <pkg>@<version>`) → detect once before and after the upgrade to keep a certificate → truthfully report the failure and try to roll back (npm can install and pin the old version; truthfully inform brew if the rollback capability is weak).

Unauthorized or revoked scan sources are always read-only.

### 3.5 Upgrade detection and prompts

- daemon once a day + When opening the engine settings page, it will read-only query the latest version of npm registry and compare it with the current version.
- Compatibility interval: Each engine records `minSupported` / `maxVerified` (compare the protocol version, such as `ling-codex-app-server/0.1` corresponding interval). There is a new version within the range → the card prompts "upgradeable" and the user clicks to execute; outside the range → "Waiting for Ling adaptation" is displayed and no upgrade button is provided.
- Manual read-only source: only updates the display when version changes are detected, and does not prompt for upgrade actions. When it is below the lower limit, it prompts and attaches the corresponding package manager command.

### 3.6 Authentication and isolation

The managed copy and the user's native CLI share the host authentication directory (such as `~/.codex`) by default, and the user logs in once and it is common to both parties; when isolation is required, the managed process can use an independent `CODEX_HOME`. The two sources do not conflict and can exist at the same time.

### 3.7 Reuse existing assets

profile/revision/fingerprint, installation and connection detection, owned spawn, login challenge, concurrent semaphore (4 slots per runnerId), and settings page management interface are all reused. This solution does not add an execution path, only the "Installation and Life Cycle" management plane.

## 4. Structure and changes

```mermaid
flowchart TD
    A[Open settings] --> B[engine-scanner read-only scan]
    B -->|detected| C{Authorization state}
    C -->|not authorized| D[One-time authorization dialog]
    D -->|allow| E[Record authorization and manage in place]
    D -->|deny| F[Read-only probe path]
    B -->|not detected| G[Managed installation button]
    G --> H[managed-installer download/verify/place]
    E --> I[engine-upgrader]
    H --> I
    I --> J[update-checker read-only check]
    J -->|new version within range| K[One-click upgrade/rollback]
    J -->|outside range| L[Wait for Ling adaptation notice]
```

Changes:

| Layer | New module | Description |
|---|---|---|
| contracts | engine source/authorization/upgrade status type, engine directory contract | versioning schema |
| daemon | `engine-scanner`, `managed-engine-installer`, `engine-authorization-store`, `engine-update-checker`, `engine-upgrader` | all fail-closed |
| daemon routes | Management endpoints such as `/execution-engines/scan`, `/install`, `/authorize`, `/upgrade` | Management sessions inherit existing token/CSRF |
| web | Engine card state machine (detecting/detected/installing/upgradable/waiting for adaptation), authorization pop-up window | Single setting entrance |
| Evidence | The hosting package enters the recover-notices evidence system | Reuse existing generators |

## 5. Security and Evidence Boundaries

- Download: https + pinned version + sha256 verification + temporary directory + atomic placement; if verification fails, the temporary directory will be deleted.
- In-situ upgrade: all commands, output, before and after versions, and summaries are kept as certificates; do not pretend to be dead if you fail.
- Authorization: one-time grant, written certificate, revocable at any time; immediately returned to read-only after revocation.
- Supply chain: The managed and installed npm package takes `recover-notices` to generate source evidence, which is the same system as canvas/keyring evidence.
- Don't do: Silent automatic upgrade, unauthorized writing of the user's global environment, and relaxation detection.

## 6. Implementation plan

### P0 automatic scanning and identification (first, available independently)

- daemon `engine-scanner`: PATH + common location + command name table, read-only, output candidate list
- Connect to existing installation detection and output "Detected/Old version/Not found" results
- Web engine card showing scan results with "enabled" confirmation
- Tests: scanner unit (fake PATH/fake directory), probe integration, card e2e
- Acceptance: When a machine with Codex installed opens the settings page, it displays "Codex <version> detected". After one-click activation, the existing connection check can be run.

### P1 managed installation

- daemon `managed-engine-installer`: npm package download/verification/decompression/atomic placement/rollback cleanup
- Engine package name and version table (contracts constant) + compatibility interval table
- State machine and routing: `/execution-engines/install` + progress query
- Web card "Install" button and status display
- Test: installation successful/summary failure/network failure/rollback path; post-installation file detection passed
- Acceptance: In environments without codex, the files will be available after installation, and the login process will remain the same.

### P2 one-time authorization and in-place upgrade

- Authorization storage (user state, versioned schema) + revocation
- Authorization pop-up UI
- `engine-upgrader`: Package manager identification (brew/npm -g), in-place upgrade execution, before and after detection, failure reporting and rollback attempts
- Test: Authorization life cycle, upgrade success/failure/rollback, rejection of write operations after revocation
- Acceptance: After authorization, Ling can upgrade the scanned engine from the old version to the new version within the range and retain the certificate.

### P3 upgrade detection and prompts

- `engine-update-checker`: Daily + read-only check npm latest version when the settings page is opened
- Compatible with interval judgment and card prompts (can be upgraded/waiting for adaptation)
- One-click upgrade button to access the corresponding path of P1/P2
- Test: detection scheduling, interval judgment, prompt display
- Acceptance: After the official releases a new version within the range, a prompt will appear on the card. Click to complete the upgrade and roll back.

Stage dependencies: P0 is independent first; P1 relies on P0 for detection multiplexing; P2 relies on P0 for scanning and authorization storage; P3 relies on the upgrade execution surface of P1/P2.

## 7. Summary of acceptance criteria

- All new paths include unit + integration testing; web card state machine includes e2e
- No path to relax existing fail-closed probes
- The user's global environment has zero writes in the unauthorized state (proven by testing)
- Documents: This plan, settings page copy, and maintenance manual will be updated simultaneously

## 8. Open questions

- The distribution channel of Kimi CLI needs to be verified (currently not through npm); P1 does not cover its hosted installation.
- The package manager difference (winget) of Windows in-place upgrade can not be covered by the first version of P2, and it falls to manual guidance.
- The hosting value of the OpenClaw engine is low (it is the gateway itself), and the first version of the hosting installation only covers Codex / Claude Code.
