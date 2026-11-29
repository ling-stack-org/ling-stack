# Ling Product Backlog

> Summarized from users' needs regarding DeepSeek evaluation, dsh-purge, automation, version updates, MCP, plug-ins and voice. The status is based on the current repository implementation, and existing capabilities are not repeatedly listed as "development from scratch".

## Conclusion at a Glance

- **Automated Scheduling**: Already have backbone capabilities that support persistence definitions, drafts, run records, schedulers, manual runs, and approvals; desktop notifications, rich monitoring sources, external delivery, and external action proposals still need to be completed.
- **Version number and update tips**: Desktop, Web, daemon health and CLI use a unified product version. For the current value, see [VERSION](../../../VERSION); the daemon protocol version is `1`. There are already GitHub Releases stable version checks, settings page manual checks, release page jumps, tag-triggered Desktop Draft builds, and Desktop update prompts for daemon product/protocol mismatches; automatic download/installation has not been enabled.
- **Plug-ins and MCP**: Internal/built-in plug-in management, MCP preset, status and health check are already available; the community plug-in market and user one-click installation are still in the follow-up stage.
- **dsh-purge**: Currently, it should be evaluated as an independent implementation/compatibility layer. Capability disassembly and authorization, issuance, and runtime coupling verification should be done first, and then the integration method can be decided.
- **Voice conversation**: The protocol layer already has audio content types and audio model catalogs, but end-to-end recording, speech recognition, speech synthesis, and continuous conversation UI have not yet formed a complete product closed loop.
- **Cross-App Automation**: Ling already has automation execution and desktop Computer Use/MCP foundation; system apps such as calendars, reminders, memos, etc. need to add controlled native adapters and tool directories.

## P0: Basic product closed loop

### 1. Unified version number and update prompts

**Goal**: Old versions of Ling can prompt users after GitHub releases a new version.**Current Baseline**:

- Desktop package already has semver version number.
- There are stable GitHub Release queries, version comparisons, 24-hour throttling, Chinese prompts and release page jumps.
- The current policy is "prompt + user manual download", no automatic download/installation.

**To be done**:

- [x] Unify the product versions of Web, Daemon, Desktop, and CLI; daemon health and CLI display the protocol version at the same time.
- [x] Add the "Current Version, Check for Updates, Last Check Time, Release Notes" entry on the settings page.
- [x] GitHub Release workflow supports formal tags to trigger dual-platform builds and create Drafts; signing, acceptance, and final Publish are still performed by maintainers, and update checks will discover stable Releases that have been released.
- [x] Added "Ling needs to be updated" prompt when the daemon/client product or protocol is incompatible.
- Subsequent options: automatic download and installation after signature verification; maintain the manual installation strategy first.

**Acceptance**: A prompt appears after the old version reads the new stable Release; draft/pre-release is not triggered; network failure does not affect startup; the version number is consistent with the Release tag.

### 2. Automation: Allows sending commands to other apps

**Goal**: The user says "Help me put this thing into the calendar/reminder/memo", Ling can generate structured actions and execute them after confirmation.**First batch of Apps**:

- macOS Calendar: Create, query, modify, and delete events.
- macOS Reminders: Create, complete, modify, delete reminders.
- macOS Notes: Create, append, search, and open notes.
- Subsequent extensions include Windows Outlook/To Do/OneNote, mobile system calendar and reminders.

**Implementation Points**:

- Added `native-apps` deep module: uniformly lists apps, capabilities, parameter schema, availability and execution results.
- Each action first forms a structured preview, and then goes through the existing approval/confirmation chain; write operations are confirmed one by one by default.
- macOS prefers native EventKit/system bridging; AppleScript only acts as a restricted adapter, and parameters are passed via argv/structured data.
- All actions are written into audit records and support cancellation, retry, idempotent keys and failure recovery.
- Automated schedules can invoke these tools, but external side effects must retain approval policies.

**Acceptance**: Natural language generates a correct action preview; writes the real App after user confirmation; repeated runs do not create repeated creations; rejection/cancellation is clearly recorded.

## P1: Plug-in and MCP ecology

### 3. Built-in plug-in recommendation source/community plug-in market

**Goal**: Users can see the recommended plug-ins when they open the plug-in page. They do not have to manually fill in the address source and can use Ling by clicking on the installation button.**Current Baseline**: Internal/built-in plug-in management, MCP preset, plug-in status and health checks are available; the design document makes it clear that the third-party plug-in API, market installation and untrusted sandbox have not yet been completed.**Independent distribution progress**: Official remote package manifest v2, static catalog schema, HTTPS/SHA-256/Ed25519 verification, versioned cache, atomic switch, rollback pointer, daemon catalog/remote installation/update check routing and plug-in Release workflow have been implemented. Chrome, Office native products and Release signing secrets need to be configured in the corresponding platform CI before Desktop embedded resources can be removed.**To be done**:

- Create a built-in catalog (version, platform, source, license, permissions, MCP servers/tools, configuration fields, health check, update strategy) officially maintained by Ling.
- The plug-in page is divided into "recommended, installed, updateable, and manual addition"; it supports search, classification, details, and pre-installation permission preview.
- In the first phase, only manifest + MCP/skill/config resources are allowed, and no code is directly loaded.
- Install to local cache, record source, version, summary, checksum, installation time; support uninstallation, disabling, and rollback.
- User-defined address sources are supported as advanced entries, but no input is required by default.
- Introducing plugin update checks, compatibility checks and migration tips.
- The restricted third-party plug-in SDK and isolated runtime will be opened later.

**Acceptance**: The clean workspace can load the official catalog; after installing the GitHub/MCP preset, you can see the health status on the plug-in page; tools must be explicitly assigned and approved; sources and permissions can be traced.

### 4. MCP one-click connection and use

**Goal**: Connect directly to MCP from plugin details, automating configuration, key referencing, tool sync and distribution.**Current Baseline**: MCP server CRUD, secret refs, check, status snapshot, and sync tools are available.**To be done**:

- The plugin manifest declares the MCP transport, environment variables/Keychain references, required permissions, and recommended tools.
- Connection Wizard: Select Local Process/Remote HTTP/SSE → Fill in Configuration → Key Reference → Check → Synchronization Tool.
- Provide a clear entry point to "enable this plug-in tool" in the session/teammate configuration.
- Actionable diagnosis is given for connection failure; only the ref is displayed for the key, and the secret is not echoed.
- The MCP tool supports batch start and stop by plug-in, version compatibility and healthy refresh.

**Acceptance**: The tool can be explicitly bound after one-click connection; the status is consistent after disconnection, restart, and refresh; the secret does not appear in the log/UI.

## P1: evaluation capability alignment

### 5. Evaluation model system

**Goal**: Refer to the standard mode, PTC mode, minimalist mode, creative mode, and Red team mode of DeepSeek evaluation to provide understandable and configurable running modes in Ling.**To be done**:

- Establish `RunMode` configuration model: tool collection, permission preset, context compression, concurrency, approval, output style.
- The first phase provides: standard mode, tool calling mode, minimalist mode, and creative mode; Red team is used as an internal evaluation mode with separate permissions files.
- Mode switching only changes the running configuration and does not bypass the daemon, approval, MCP and audit state machines.
- Display the current mode in the session, save to running snapshot, support workspace defaults.
- Complete UI, schema, migrations and tests for each pattern.

**Acceptance**: After switching modes, new runs will use the corresponding configuration; old runs can restore the original configuration; the mode will not implicitly expand tool permissions.

### 6. dsh-purge integration evaluation and implementation

**Goal**: Bring the valuable capabilities of dsh-purge into Ling instead of directly copying the DeepSeek evaluation private implementation.**Phase A: Teardown and Decision**:

- Take stock of the functional boundaries of dsh-purge: prompt word/configuration cleaning, shim, override, engine-level approval/sandbox processing, backup and rollback.
- Check source code license, third-party dependencies, coupling to DSH private paths/protocols/build products.
- Form capability mapping: which ones belong to Ling kernel, plugin host, approval policy, runtime adapter, and release tooling.

**Phase B: Ling native implementation**:

- Transform the reusable part into Ling's configuration migration/verification module to provide dry-run, difference reporting, backup and rollback.
- Integrate approval, sandbox and tool authorization into Ling's existing kernel without injecting bypass logic.
- Added CLI: `ling doctor` / `ling config check` / `ling config repair --dry-run`.
- All modifications are auditable and recoverable, and direct overwriting of user keys and workspace data is prohibited.

**Acceptance**: It can be run repeatedly on the test workspace; it can be rolled back if it fails; it does not depend on the DSH installation path; the test covers configuration damage, old version migration, and partial failures.

## P1: Voice chat

### 7. Voice input, voice output and continuous dialogue

**GOAL**: Support press-to-talk/click-to-record, speech recognition, voice announcement after model answer, and interruption and continuous conversation like OpenClaw.**Current Baseline**: The underlying protocol can carry audio, and the audio model has been recorded; the end-to-end voice interaction of the product has not yet been closed-loop.**To be done**:

- Web/desktop/mobile recording controls: permission application, recording status, waveform, cancellation, re-recording, upload.
- STT adapter: Cloud/local model for system identification or configuration; unified transcript schema.
- TTS adapter: configured by provider/model/voice; streaming and stopping.
- Conversation pipeline: audio input → transcript → normal run → audio output.
- Supports barge-in (interrupting playback by user speaking), pause/continue, and failure to return text.
- The recording file is saved temporarily for a short period of time by default, and the user only enters the workspace artifact after explicitly saving it.
- Manage microphone, speakers, language, voice, autoplay and privacy options in settings.

**Acceptance**: A complete voice conversation can be completed on the desktop; it can be interrupted during playback; the text process continues when there is no microphone/network failure; temporary recordings will not be leaked to the log.

## P1: Brand and animation

### 10. Electric Logo animation

**Reference**: [React Bits Electric Logo](https://reactbits.dev/animations/electric-logo)**Goal**: Transform the Ling Logo into a brand animation with a sense of current/neon energy, which can be used for brand display around startup pages, empty states, login/welcome pages, and desktop application icons.**To be done**:

- Evaluate the React Bits example implementation, dependencies, licenses, and production build volume.
- Extracted as Ling's own `AnimatedLogo` deep module, the interface only exposes size, theme, playback status and degradation mode.
- Supports static logo, hover/page entry animation, loop playback and reduced-motion degradation.
- Adapt to Ling's current dark theme, blue brand color and light theme.
- The first batch of access startup pages, empty Web workspaces, empty plug-in pages, and desktop startup/update prompts.
- Handles high DPI, low performance devices, window hiding/background pause, SSR/screenshot testing and accessibility tags.
- Keep static SVG/PNG fallback to avoid animation failure affecting the loading of the main interface.

**Acceptance**: Web and Desktop displays are consistent; remain static when reduced motion is enabled; motion effects will not continue to occupy background resources; build product volume and frame rate reach the release threshold; retain brand static assets as a fallback.

### 11. Electric Border Think Level Special Effects

**Reference**: [React Bits Electric Border](https://reactbits.dev/animations/electric-border)**Goal**: When the model's thinking level reaches the highest level, display a current border effect for the dialog box or message input area to strengthen the status feedback of "high-intensity thinking".**Trigger Rule**:

- Enabled only for models that declare support for thinking levels.
- This is only triggered when the current thinking level is the highest level supported by the model.
- Models that do not return to thinking level, only support normal dialogue, or maintain normal borders when in error/cancelled state.
- The special effects state is driven by the real running configuration, not guessed based on the UI copywriting.

**To be done**:

- Evaluate dependencies, license, Canvas/CSS implementation, and production build volume of the React Bits example.
- Extracted as Ling's own `ElectricBorder` deep module, the interface only accepts `active`, `intensity`, `theme`, `reducedMotion` and size.
- Map model capabilities to unified `reasoningEffort`: `none`, `low`, `medium`, `high`, `xhigh` or provider custom level.
- Explicitly display top grade flags in model selector/thought level controls.
- Smooth entry when thinking starts and smooth exit when thinking ends, cancels, reports an error or downgrades.
- Supports dark/light themes, low performance devices, window background suspension and `prefers-reduced-motion` downgrade.
- Avoid affecting the readability of the input box, focus ring, keyboard operations and accessibility status reporting.
- Added screenshots, interaction and state machine tests to cover top level, non-top level, unsupported model, cancellation and error paths.

**Acceptance**: A current border appears in the dialog box after the highest thinking level starts running; other levels do not appear; the border disappears after stopping; switching between models and modes does not retain the old state; use static emphasis style under reduced motion.

### 12. Ling boot animation

**Goal**: Provide a unified brand startup animation during Ling startup, desktop application loading and necessary restart recovery stages, use brand animations such as Electric Logo as a visual entrance, and provide clear feedback on startup progress and abnormal status.**To be done**:

- Design startup animation timeline: brand logo appearance, energy/current effect, loading completion and transition into the main interface.
- Reuse the visual language of `AnimatedLogo` / `ElectricBorder` to unify the brand experience on Web, Desktop and subsequent mobile terminals.
- Distinguish between cold start, hot start, daemon connection, recovery workspace, first startup after update and startup failure.
- Bind the real startup phase: daemon, configuration, plug-in/MCP, workspace and renderer ready; do not use fixed delay to fake completion.
- Supports the shortest display duration and fast device skip strategy to avoid slow startup; reduces animation resource usage during background recovery.
- Provide `prefers-reduced-motion`, low-performance devices and barrier-free downgrade solutions, retain static logo and progress text.
- Added startup failure, timeout, daemon unavailability, plug-in recovery failure and retry entry.
- Covers Electron clean launch, daemon restart, window reload, post-update startup, screenshots and performance testing.

**Acceptance**: The boot animation can accurately enter the main interface; it will not end early before the real ready state is completed; startup failures are visible and can be retried; static logo/progress is used under reduced motion; animation will not block daemon or main interface interactive initialization.

## P2: Experience and ecological improvement

### 8. Combination templates for automation and system apps

- "Read the calendar and generate a briefing every day at 9 o'clock".
- "Add the to-do items in the conversation as reminders."
- "Append meeting minutes to designated memo".
- "Summarize the project progress and write it into Notes/documents every Friday."

Each template should reuse AutomationDefinition, common Run, MCP/native tool, approval and artifacts, without setting up a separate task system.

### 9. Plug-in market operation and release pipeline

- GitHub repository/Release automatically generates catalog entries.
- CI verifies manifest schema, license, permission statement, platform compatibility, MCP health check.
- Plug-in ratings/downloads/latest updates are only used as discovery information and cannot replace source and permission display.
- catalog signing, caching, rollback and offline mechanisms.

## Recommended implementation sequence

1. **Do the version and update experience first**: Most of them have been implemented, and the UI/release assets/protocol prompts have been added.
2. **Make a minimum closed loop of cross-App automation**: macOS Reminders + Calendar two write actions, connect to existing approvals.
3. **Make MCP one-click connection**: Connect existing MCP routes with plug-in details/wizards.
4. **Make official built-in catalog**: manifest + MCP preset first, do not load any code yet.
5. **Make evaluation mode**: Change mode to RunMode and permissions default.
6. **Make voice MVP**: Desktop recording + STT + TTS + interrupt.
7. **Final processing dsh-purge**: After completing the source code/license/coupling evaluation, choose native rewrite or isolation adaptation.

## Things that should not be directly committed at this time

- Any community code can be installed with one click and run directly in the main process.
- Copy dsh-purge's internal shim/override unchanged into Ling.
- Voice capabilities cover all platforms, all providers and offline scenarios.
- Automatically download and silently install desktop updates.
