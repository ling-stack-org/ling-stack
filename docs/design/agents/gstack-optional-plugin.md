# gstack optional plug-in design

- The status is to achieve branch delivery, and the main package decoupling, Daemon interface, plug-in page entry, version retention and recovery logic have been implemented. The dual-platform installation version and real user acceptance are still to be completed.
- Baseline is Ling `52346c7f8` and Desktop Pre-release `v0.6.2-alpha.1` on 2026-11-26.
- Scope includes plug-in installation, skill loading, task execution, and upgrade migration for macOS arm64 and Windows x64.

## product decisions

Ling's main installation package only retains gstack's plug-in entry and access code. Users install or connect to the upstream gstack, and then enable it in the required workspace. New users can open sessions and workspaces when they first launch offline, and use native offline-ready features. The status of plugin directories, caches, and dependencies only affects the corresponding gstack functionality. gstack is accessed through common plug-in and skill registration portals, and its adaptation module is responsible for unique runtime and host mapping.

The default source of gstack is [garrytan/gstack](https://github.com/garrytan/gstack). Priority is given to reusing upstream source code, installation instructions and verifiable build products, and Ling's existing host adaptations are used. If a platform requires out-of-the-box installation assets provided by Ling, an existing build of the same locked version can be used to produce independent signed assets, reusing [Ling's official plug-in release mechanism](../integrations/plugin-independent-packaging.md). The upstream version and Ling adapted version are recorded separately.

The macOS DMG for version `v0.6.2-alpha.1` is 794,517,399 bytes and the Windows installer is 743,682,530 bytes. The gstack resource after installation of this version of macOS is approximately 1.37 GB. Archive and decompression sizes are recorded for the main package and standalone runtime respectively. Chrome and TestSavant models are fetched on demand by the standalone runtime. [Pre-release and verification checklist](https://github.com/ling-stack-org/ling-stack/releases/tag/v0.6.2-alpha.1)

## Installation and connection

Expand "Project" in the sidebar, enter "Plug-in Management → Skill Pack", and select gstack or Superpowers. Each item displays the installation status, version, whether the current workspace is enabled, and available install, connect, or rollback operations.

| Portal | User actions and results |
| --- | --- |
| Installation from official sources | Superpowers "installations" are downloaded and verified from fixed official archives. gstack's "Installation Guide" provides steps to prepare the Ling runtime from fixed upstream sources. |
| Connect to native installation | gstack Select the Ling run directory appropriate for the current platform and fill in the manifest SHA-256 from an independent build record or a trusted distribution channel. Superpowers selects the upstream repository root or `skills`. After the connection is successful, the enable switch only affects the current workspace. |
| Use existing Ling resources | If an old verified built-in version is found during the upgrade, you can confirm activation on the plug-in page and reuse the same version resources. |
| Enter from the skill entrance | When explicitly calling a skill package entry that is unavailable in the current workspace, execute the entrance prompt to install and enable the corresponding skill package. |

Upstream `setup` registers skills by host. The current fixed version supports hosts such as Codex and Claude Code. Ling's rendering adaptation is located in this repository. Upon verification, none of the three most recent upstream GitHub Releases had platform binary assets attached. Therefore, the current gstack entrance is the official installation instructions plus native connection. The verified old Ling resources can be directly reused. The automatic build entrance remains in the independent candidate preparation process and has not yet been marked as "one-click installation" on the plug-in page. Superpowers fixed commits support Ling internal downloads, checksums, and snapshot releases. [Upstream Host Installation Contract](https://github.com/garrytan/gstack/blob/47d639abffa882b8cbb641d7d1dedf08ecada9ec/docs/ADDING_A_HOST.md) · [Upstream Release](https://github.com/garrytan/gstack/releases) · [Ling Host Adaptation](../../../scripts/gstack/render-upstream.ts)

### Prepare gstack runtime from source

Runs in native macOS arm64 or Windows x64 environments. Prepare Git, Node.js 22.22.1 or newer, Bun 1.4.2 or newer, Bash, Go, and platform build tools. The script fetches locked commits from the official repository and generates a runtime in a separate directory. The working directory budget is 12 GiB, leaving at least 20 GiB of disk headroom during the build process. macOS can be executed in the Ling source code root directory:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm --filter '@ling-stack/core...' build
gstack_build_root="$(realpath "$(mktemp -d)")/gstack-runtime"
node scripts/gstack/prepare-desktop-candidate.mjs \
  --workspace "$gstack_build_root" \
  --bun "$(command -v bun)" --shell "$(command -v bash)" \
  --go "$(command -v go)" --local-bounded
```

Windows uses the same script, passing in the Bash absolute paths for Windows native Bun, Go and Git for Windows in the parameters. After the generation is completed, click "Connect Folder" in the gstack entry, select `$gstack_build_root/artifacts/native/desktop-executable`, and fill in the value of the build output `selection.identity.manifestChecksum`. This directory contains siblings `gstack` and `gstack-browser`. The Ling build script generates the Ling host directives and binding manifest for the skill. Codex and Claude Code's `setup` generate their own host files. If the current workspace has been using a known old Ling runtime, the plugin page will offer "Use last installation".

[Pinned upstream commit](../../../scripts/gstack/upstream-lock.json) · [Standalone build entry point](../../../scripts/gstack/prepare-desktop-candidate.mjs)

When connecting to a local installation, first check the source and version, and then check the skills, references, tools, and dependencies. The official Git source can be used as input for access, and running files requires its own verification basis. After a successful connection, Ling reads the resource from the read-only authenticated version. Files that can directly match the audited list can be reused, and the parts lacking verification basis are prepared based on the fixed upstream version and Ling adaptation steps. When the run file of any capability is not ready, the plug-in page will give the corresponding status. Users manage external installations through the original host, and "recheck" in Ling previews changes and enables them as another generation of resources after adoption. Ordinary official skill synchronization and shared skill import are still managed according to their respective contracts, and their skill snapshots will not become runtime installation certificates. [Official skill source](managed-official-skill-source-p16.md) · [Shared skill discovery](../integrations/external-agent-skill-discovery.md)

## Universal host access

The upstream is responsible for preparing and updating its files, and Ling is responsible for identifying contributions, registering sources and versions, managing enablement, and applying its own permissions when tasks are executed. Extension authors can use existing skills catalog and plugin manifest formats. Users can also use Ling's interface to complete the connection.

| Extended form | Ling access method | Operating conditions |
| --- | --- | --- |
| Common Skills Catalog | Provide `SKILL.md` and reference files in [Agent Skills format](https://agentskills.io/specification). Existing shared entries can be found in the workspace or in the user's `.agents/skills` for preview, adoption, and assignment by the user. | Skills can use Ling tools that have been opened for this task. Shared import can leave the script as a source file, and executing the script requires corresponding runtime access. |
| Skill pack with tools | Using existing `.ling-plugin/plugin.json`, declare `skill-pack` contribution and its resource path. Reusable tools prioritize integration into existing MCP contributions or already supported runtimes. | Ling verifies sources, plug-in and interface versions, platforms, tools and dependencies. Each workspace is enabled and authorized according to existing policies. |
| Host-specific extensions | Adapters map upstream tool calls to Ling's existing capabilities. For example gstack's question mapping and managed `browse` startup. | Workflows that rely on host-specific hooks, tools, or APIs need to verify corresponding adaptation. Missing items are marked in the preview, and other eligible skills can still be accessed. |

Shared skills and plug-ins follow their respective existing source and trust rules, and share the same entrance for skill release, distribution and execution. Plugin registration inputs follow the plugin ID, version, contribution type, and path. Ling reads and verifies these claims, records the verified digest, and checks for naming conflicts before registering them. Permissions are determined by existing settings for tasks and workspaces. Skills with the same name but different ownership appear as conflicts in the preview. When updating from the same source, existing definitions and task bindings are processed according to existing snapshot rules. [Shared skill release rules](../integrations/external-agent-skill-discovery.md#publish-semantics) · [Plug-in SDK](../platform/internal-registry-plugin-sdk.md#modular-contribution-contract)

The settings page calls the daemon to complete status reading, connection, registration, activation, deactivation, uninstallation and rollback. The gstack connection requires the user to select a prepared Ling run directory, Superpowers can be downloaded from the fixed official archive. Subsequently, the CLI entry of the same registration process can be called in `setup --host ling`. Both entries should reuse the same daemon record. [Existing CLI](../../../packages/cli/src/main.ts) · [Skill Pack Routing](../../../packages/daemon/src/features/skills/optional-pack-routes.ts)

## Status and workspace behavior

| Status | Behavior |
| --- | --- |
| Not installed | Automatic skill selection for new workspaces skips gstack, explicit selection jumps to the plugin page. |
| Preparing | The operation button display is being processed. Parallel official Superpowers installations share a single download. |
| Installed, not enabled in the current workspace | The file can be reused in other workspaces on this machine, and the user can enable it in the current workspace. |
| Enabled | Registers and assigns skills available in the current version. Actions that require Chrome, models, or other components are prompted for their respective states. |
| Missing dependencies or incompatible versions | Display the affected capabilities and remedial actions, and the remaining accepted capabilities are used in a known state. |
| Installation failed or resource corrupted | Main window and normal tasks available. You can retry the first installation, and keep the original available version if the update fails. Corrupted resources suspend execution and can be repaired. |

Node, Bun and `browse` are prepared with the standalone gstack runtime. Chrome and models are fetched on demand the first time the feature is used, and verified caches can be reused offline. External services required by the skill are handled by the corresponding workflow.

## operating boundary

```mermaid
flowchart LR
  A[Plugin page] --> B[Daemon plugin management]
  C[Official source or user-selected installation] --> B
  B --> D[Verify and retain local version]
  D --> E[Enable in workspace and register skills]
  E --> F[Bind the exact version to the task]
  F --> G[Ling Runner and existing approvals]
  D --> F
```

- **Desktop Build and Startup** is responsible for normal startup and providing plug-in entry. Move gstack resource preparation, native build, packaging, archive verification and browser smoke to plug-in release or access acceptance. The main package verification can still be started when the network is disconnected and gstack does not exist, and check that there is no gstack running file in the archive. Cache misses, corruption, and retention overruns on the startup path are converted to plug-in status. [Desktop build process](../../../.github/workflows/desktop-prerelease.yml) · [Delayed resource parsing](../../../packages/daemon/src/features/skills/packaged-resolution.ts) · [Archive verification](../../../scripts/release/verify-desktop-package.mjs)
- **Plug-in Management** Reuse existing installation records, start and stop, update, rollback and audit. Verified resources are saved as digests in the user cache, and the workspace records their own selected version and enabled status. The full gstack resource exceeds the current remote installer's 1 GiB unpack limit. If independently signed assets are provided, the download and unpacking paths need to verify the capacity, number of files, signatures, and complete file list. [Download installer](../../../packages/daemon/src/features/plugins/remote-package.ts) · [Native runtime verification](../../../packages/core/src/official-plugin-runtime.ts)
- **Skill Management** contributed to gstack registration `skill-pack`. The existing remote contribution access only handles MCP, and skill loading follows gstack's atomic release, stable skill ID, complete text, and dependency verification. Only enabled and runnable entries go into automatic selection. Bindings to gstack are retained in existing templates and workflows, and there is clear status when plugins are missing. `implement`, `checkpoint`, etc. Ling native capabilities are registered by Ling and are available independently. [Plug-in contribution access](../../../packages/daemon/src/features/plugins/install.ts) · [Valid skill list](../../../packages/daemon/src/features/skills/registry.ts) · [Skill source release](../../../packages/daemon/src/features/skills/bundled-startup.ts)
- **Task Execution** Resolve entry points and compatible runtimes from verified versions, run gstack tools with absolute paths, status isolated from workspace or task. Installed, workspace enabled, and capabilities available are independently determined. Tool calls inherit the Runner's workspace permissions, approvals, and auditing. Skill text, project directory, or inherited `PATH` do not have permission to replace managed entries. Abilities not provided by the host are displayed according to their actual status. The browser's content security processing follows the existing contract, and component failure is handled according to the corresponding unavailable semantics. [Run Binding](../../../packages/daemon/src/features/skills/packaged-runtime.ts) · [Host Tool Mapping](../../../packages/daemon/src/features/runs/gstack-host-context.ts) · [Browser Launch](../../../scripts/gstack/packaged-browse-launch.mjs)

## Upgrade, restore and uninstall

1. **Upgrade from built-in version.** Retain existing skill snapshots, user changes, approvals, teammate bindings and workspace status. Recheck old `sources/bundled-gstack` caches on demand and reuse the same local file for the same digest. Tasks that have been bound to a version before the first upgrade can be restored according to the original binding. Relevant restoration will be suspended after the plug-in is explicitly disabled in the workspace. New gstack tasks are entered after the user enables the plugin. Existing skill records themselves will not trigger downloading or activation.
2. **Task fixed version.** Existing bindings continue to record resource manifest summaries, upstream commits, Ling adapted versions, and skill source summaries. Running and pending recovery tasks look for the same generation by snapshot. When missing or damaged, the "Prepare the version used for this task" entry is given to preserve history and artifacts. Only the same version verified by the original digest can continue the task.
3. **Updates and rollbacks.** The new version enters the temporary storage first, and after passing the verification, the local selection is switched atomically. The workspace publishes the complete skill batch according to this version when the skill is enabled and loaded. If it fails, you can try again. Preserve follow, pin, rollback, existing draft, and archive semantics. Executions that have already been started continue using their own bindings. Network anomalies, concurrent installations, verification failures, and insufficient disk capacity only affect this update.
4. **Deactivate and uninstall.** Deactivate immediately prevents the current workspace from obtaining new gstack execution permissions, and the ongoing execution is ended through the existing cancellation process. Uninstall revokes availability for new executions and preserves task snapshots, user files, and audits. The plug-in page displays reserved versions for use by other workspaces and pending recovery tasks. Only managed files that are confirmed to have no references can be recycled. When the cross-workspace reference proof is still missing, recycling or updating is postponed and Ling starts as usual. Connected external installations are managed by their original host. [Existing retention rules and migration evidence](../integrations/plugin-independent-packaging.md#native-runtime)

## Implementation sequence and acceptance

| Sequence | Delivery | Acceptance |
| --- | --- | --- |
| 1. Decoupled startup and skill list | Start as normal application ready, delay parsing of gstack status, retain existing task identity | No gstack, no user cache, and disconnected startup can open the main window and run non-gstack tasks. The main program can also be used in case of bad cache or 3rd generation lag. |
| 2. Enable optional installation | Reuse the plug-in page and enable the common `skill-pack` contribution registration and gstack adaptation. Confirm the installation paths used by the two platforms. | macOS arm64, Windows x64 from a clean environment through the corresponding installation path and existing installation connections. Verify the same enrollment and workspace enablement process with another skill pack without the gstack runtime. The host file does not change during read-only detection. There are corresponding states for failure, cancellation, missing dependencies, agents and platform limitations. |
| 3. Connect operation and migration | Workspace start and stop, skill loading, accurate version resolution, old configuration migration and rollback | Representative review, browser and PDF workflow actual execution. Verify workspace isolation, existing approvals, coexistence of two versions, update failure, reuse after disconnection, restore the original version after restarting, and protect user data after uninstallation. Override the true preconditions in the upstream capability list. |
| 4. Switch to desktop distribution | The default main package removes gstack and its build prerequisites, and the plug-in is separately accepted and the release evidence is recorded | Dual-platform installation, upgrade, cold start and archive list verification. Record the separate downloads of the main package and gstack, their post-installation occupancy, and download concurrency, and the signature version will be completed for corresponding platform acceptance. |

Step 2 requires answering two posting questions. Fixed whether the upstream version can meet Ling's compatibility and execution verification on both platforms, and whether clean machines can be ready to run through selected portals. The connection method and official installation path can be verified to support external release. If both platforms are required to complete one-click installation directly on a machine without development tools, and there are no available installation assets in the upstream, the existing build will be used to produce independent signed plug-in assets. The same version of skill and tool access rules applies to both sources.
