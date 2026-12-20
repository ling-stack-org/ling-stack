# Ling Desktop release acceptance manual

This is the single action list for releasing Desktop Computer Use PiP. It keeps the local
engineering baseline separate from real-platform release evidence so that fake sources,
unsigned packages, or provider-download checks are not reported as cross-platform completion.

Internal product packages use a separate private native-release boundary. That boundary is not
part of the public source repository and is not triggered by the common CI workflow; it can run
locked source builds, signing, and packaging on managed macOS/Windows hosts. Native publication
evidence does not replace pre-beta notarization, SmartScreen/WDAC, or Windows physical acceptance.

See the [Desktop Windows publishing decision record](desktop-windows-release-decisions.md) for
Windows provider, signing, installation-scope, and rollback decisions.

Windows bundled targets use two independent axes. `bundled_embedded` says whether the helper is
installed by `Ling Stack Setup.exe` into Ling's private resource directory and hosted by Electron
main. `signingTier` says the highest conclusion the candidate may receive.

| `signingTier` | `distributionChannel` | Allowed conclusion |
| --- | --- | --- |
| `unsigned_dev` | `development` | Engineering verification and public open-source prereleases |
| `test_signed_internal` | `internal` | `INTERNAL_TEST_PASS`; fixed `releaseReady=false` |
| `production_signed` | `production` | `RELEASE_PASS` / `releaseReady=true` only after all production gates pass |

## Support matrix

| Platform | Target | Current evidence boundary |
| --- | --- | --- |
| macOS | Apple Silicon arm64 | Cua Driver 0.9.1 has a reproducible pre-sign binary and a Darwin platform lock. The earlier Apple Development DMG and coexistence smoke covered 0.8.3. Developer ID, notarization, clean-machine TCC and upgrade/rollback require evidence for the 0.9.1 candidate. |
| Windows | x86_64 | The 0.9.1 upstream reference archive is pinned. The packaged provider requires native source-build and UIAccess audit digests, followed by Setup install, coexistence and uninstall tests. Authenticode, Publisher, SmartScreen and WDAC remain public-release gates. |
| Windows | ARM64 | Unsupported; no installer or provider payload is produced. |
| Linux | — | Unsupported; the provider gate must fail closed. |

On-demand Desktop candidates record archive size, installation startup and resource-authentication
evidence for both platforms. The installed plugin checks cover signature verification of the first
download, native invocation, update, offline rollback, and existing-configuration migration. See
[Independent plugin packaging and distribution](../design/integrations/plugin-independent-packaging.md).
Cua Driver 0.9.1 uses upstream commit `683e8b7420d10f37cd935c4b50e335d3fa3855a8`.
Two independent Darwin arm64 builds matched the locked pre-sign executable
`7359e36a4f686c6c80a3b7370480926b159c5e23f5b60a0f7691b0a8271c3952`.
The local 0.2.4 arm64 development archive passed standalone MCP `ping`, version,
health and EOF checks. The packaged Daemon from `f518e8f25` discovered 49 tools
and invoked the native `health_report` through the external local provider.
These observations cover the respective development artifacts. Native Windows
0.9.1 source-build, UIAccess audit and installed-app capture remain release gates.

On macOS arm64 (Darwin 27.2.0), the installed `unsigned_dev` on-demand Desktop
candidate from `f6227a532` started its packaged Daemon and reported granted
screen-recording permission in the current user session. The independent 0.2.4
development archive installed through the source-development Daemon at the same
commit and ran the native 0.9.1 provider. A standalone native test confirmed one
background click on a test-owned AppKit button through both the fixture event
and accessibility readback.

After installing signed catalog plugin 0.2.3 and restarting the installed
candidate, Electron launched one Driver 0.8.3 child. The packaged Daemon reused
that child for two consecutive health checks.

On 2026-12-14 the packaged Desktop candidates from `f6227a532` and `27fbd03f7`
each ran the executable from the 0.2.4 archive at plugin commit `a13af1692`
as a custom stdio MCP server in an isolated profile. Through CPA,
`gpt-6.1-terra` requested one `get_window_state` call per run.
The test gateway checked the AppKit fixture's process, window and output path
before forwarding the call. The packaged Daemon ran the driver and captured
a 920 × 524 PNG. The gateway returned only the button label from the tool
result to the model, which replied `Acknowledge probe`. The image stayed on
the host. For `27fbd03f7`, one model preflight and two streaming requests
reported 1,347 tokens in total. Desktop exited normally and its Daemon and
driver processes stopped. Official catalog activation of 0.2.4, publisher
signing and clean-machine acceptance remain open.

The `27fbd03f7` Desktop modules also ran 0.2.4 through the built-in
`mcp_cua_driver` server. CPA reported 1,319 tokens across one preflight and
two streaming requests to `gpt-6.1-terra`. The client approved one
`get_window_state` call after checking the workspace, process, window and
complete arguments. Only the button label from the result went to CPA.
The Run succeeded and SQLite recorded the approval and 36 tool policies.
The inline catalog preview incorrectly reported a missing package.

The embedded checks on the four builds in the [candidate table](#macos-arm64-development-candidates)
used a temporary entry point in Electron 45.3.1 to load the unmodified Desktop modules from
`app.asar`. The packaged executable started the Daemon. Only the isolated
Desktop cache reader received the test public key. Default trust rejected
the test signature on each build.

On 2026-12-19 the signed public catalog selected plugin 0.2.3 with Driver
0.8.3 for Desktop 0.1.0 on macOS arm64 and Windows x64. Desktop
built for Driver 0.9.1 accepts the reviewed 0.8.3 provider from the signed 0.2.2 and 0.2.3
catalog archives, including offline rollback. The active archive determines the
provider version, handshake and version-isolated state directory.

The retained \`1288663c8\` ZIP completed this lifecycle again on Darwin 27.3.0.
The catalog rejected unpublished 0.2.4, installed 0.2.2, upgraded to 0.2.3,
and selected 0.2.2 after a catalog-DNS denial and rollback. The rollback made
no catalog or release lookup. A following restart restored the provider and
all 36 tools. Its passive reconciliation added one \`checked\` event attributed
to \`system\`. The lifecycle used a temporary isolated profile and remains
development evidence.

On Darwin 27.2.0, `f6227a532` and all four builds in the candidate table
rejected unpublished plugin 0.2.4 through the official catalog, installed signed plugin
0.2.2, updated to 0.2.3 and launched one Desktop-owned Driver 0.8.3 process
after restart. The packaged Daemon rolled back to 0.2.2 while the
catalog and GitHub Release DNS routes were blocked in that process. Rollback
used the signed cache without a lookup on either route. After a normal Desktop
restart, the previous version provided the same 36 MCP tools through one
Desktop-owned child. On `1c895de9c`, the inline preview matched all 36 approval
decisions after both the update and the rollback. Both signed archives
contained the same Driver 0.8.3 executable.

The macOS ZIPs from `e866299a1` and `f6227a532` both report Desktop 0.1.0.
In a module replay, both bundled Daemon selectors chose 0.2.3 from the signed
catalog and 0.2.4 when the local candidate was added in memory. With a test
key for 0.2.4, the earlier Desktop startup code looked for the 0.8.3 executable
and rejected its missing checksum. The later code located 0.9.1. Both accepted
the signed 0.2.3 runtime. The official collector requires a higher minimum Ling
version for Driver 0.9.1. Rebuild the plugin for a verified Desktop release
before [catalog publication](../design/integrations/plugin-independent-packaging.md).

The source Daemon installed the Darwin 0.2.3 archive and upgraded to 0.2.4
through its HTTP API. The tested pairs were Daemon `f6227a532` with plugin
`a13af1692` and Daemon `cb5e711e7` with plugin `219e74a2c`.
The local catalog, archive and runtime checksums used ephemeral Ed25519 test keys.
After restart, Driver 0.9.1 from the verified cache passed MCP `ping` and the
version, platform and session health checks. With plugin downloads disabled,
rollback restored 0.2.3. Another Daemon restart ran Driver 0.8.3 from that cache.

The source Daemon also checked a test-signed 0.2.4 archive with a synthetic
minimum Ling version of 0.1.1. A 0.1.0 client refused the incompatible catalog
entry before download. When the catalog omitted the minimum, the Daemon
rejected the extracted manifest and kept the active 0.2.3 selection. The
installer checks the manifest again when reusing a cached package. A compatible
test client ran Driver 0.8.3, upgraded to 0.9.1 and rolled back to 0.8.3 with
zero network requests during rollback. The retained local 0.2.4 ZIP specifies
0.1.0 and is for development on the upgraded branch only.

On 2026-12-14, the Windows x64 archive check on macOS verified the public
catalog at source `b91652093` and six pinned ZIPs covering two releases each
of Office, Chrome and Cua Driver. The check verified archive hashes, Ed25519
signatures on the archives and runtime checksums, and the files listed in
each checksum inventory. Both Cua ZIPs contained the same 0.8.3 executable.
When the catalog-wide stable version was set to 0.2.4 in memory, the Windows
probes selected 0.2.3 from the compatible records and checked both historical
pins. Windows execution and native 0.9.1 evidence remain outstanding.

On the same Mac, each candidate DMG from `f6227a532` and `27fbd03f7` supplied
the Desktop package metadata and trust policy from a read-only mount.
Fifteen compiled verification modules matched their ASAR entries
byte for byte. Running those modules in Node with the default trust root rejected
the test-signed cache. With the test key passed to the isolated cache reader,
the Desktop platform verifier used macOS system tools to confirm the arm64
Driver's ad-hoc signature, code identifier, CDHash and empty entitlements.

For `f6227a532` and the four builds in the candidate table, the read-only DMG and ZIP matched the
build inventory across 4,431 regular files and 14 symbolic links. The 15 Office
native source inputs matched the candidate commit, both shipped source copies,
and the build manifest. Electron 45.3.1 from the DMG loaded the ad-hoc-signed
`office-local.node`, wrote and installed a test DOCX, verified its complete
contents, and closed every native resource. The `1c895de9c` test used a
deeper fixture directory and closed 18 resources, including both extra
ancestor handles. The other runs closed 16.

The fixed Office packaging inventories omit
`apps/desktop/shared/cua-driver-catalog-source-seal.mjs`. Packaged Desktop
uses this module to choose the Cua executable and check the legacy catalog
lock. Its freshly compiled bytes match the copy in the shipped ASAR. The strict
source reader rejected the existing record. The proposal for `f6227a532`
and the proposals for all four candidates below passed all six development
prerequisite checks in separate temporary copies.

### macOS arm64 reconnect audit on `1288663c8`

The on-demand Desktop 0.1.0 development archives have these SHA-256 digests.

- `Ling-Stack-0.1.0-macos-arm64.dmg` — `7b1584c9ec839a970c3e0c6d77e4096e48f709ea3750d7e00a0045f009ef41e5`
- `Ling-Stack-0.1.0-macos-arm64.zip` — `d0501fe4ee50ea2ddc6349e80279364ef58a6eec9b5faf15dd3f7133b9ed8bc1`

On Darwin 27.2.0, the ZIP and read-only DMG matched the inventory of 4,431
files and 14 links. Packaged Electron wrote and verified a synthetic DOCX
and closed all 18 native resources. Across nine launches, this DMG and
`1c895de9c` shared one isolated profile with signed plugin 0.2.3.
The enabled and disabled settings survived both directions. All 12 audit
event IDs matched SQLite. The [reconnect check](../../packages/daemon/src/features/plugins/cua-driver-bundled-activation.ts)
recorded `system` for all three automatic checks on `1288663c8` and
`local-user` for manual checks. The earlier build attributed both to the user.

Separately, a temporary Electron entry loaded the ZIP's Desktop modules
and packaged Daemon. Default trust rejected the local 0.2.4 signature.
Only the isolated cache reader trusted the test key. Driver 0.9.1 used a
116-byte socket path and renewed its authority on Daemon restart. All 36
inline approval decisions matched the Run snapshot. With fixed protocol
responses, one approved `get_window_state` read the AppKit button and
returned a 920 × 524 image locally. Disabling Cua removed the tools and
the preview. Electron logged a sandbox extension warning and late
availability reports failed during shutdown. All owned processes exited.

The original build passed five of six prerequisites. The Office inventory
omitted the catalog source seal and 33 of its 2,099 digests differed.
The isolated 2,100-input proposal passed all six checks on Darwin 27.2.0.
Independent review and maintainer adoption remain open.

On Darwin 27.3.0 the existing DMG passed installed startup with an owned
Daemon and a loaded main window. The empty profile reported
`darwin_platform_adapter_not_installed` and a shutdown report returned
`availability_daemon_unavailable`. The separate 0.9.1 executable passed
MCP initialization, health, managed state isolation and restart checks.
This run did not exercise interactive capture. A fresh prerequisite
inspection passed four of six checks on the original source and five with
the same isolated Office proposal and original Xcode toolchain. The
restricted runtime still requires review of the new OS fingerprint.
Both archives retain `releaseReady=false`.

### macOS arm64 development candidates

Desktop 0.1.0 uses on-demand plugins and ad-hoc signing. The following SHA-256
digests identify the local archives even when another build has the same name.

| Source | File | SHA-256 |
| --- | --- | --- |
| `1c895de9c` | `Ling-Stack-0.1.0-macos-arm64.dmg` | `98b4c8e2818e4c60db0c584d7d0c67373221881b2bd7d42e21bcfa29ef08451f` |
| `1c895de9c` | `Ling-Stack-0.1.0-macos-arm64.zip` | `3198919eee980bca9b84f579d5b9331bcf1f722aab121054bb539515da642cd9` |
| `cb5e711e7` | `Ling-Stack-0.1.0-macos-arm64.dmg` | `ef5378b417ad6fd592d312dfec7e326d8f5dab7f1dd634ac021a8fede59ef06e` |
| `cb5e711e7` | `Ling-Stack-0.1.0-macos-arm64.zip` | `5ab07149830ae12265321856c8300f750e4e58eb0f30f97fcd558db4d57a719d` |
| `c117e11d0` | `Ling-Stack-0.1.0-macos-arm64.dmg` | `11e4d3774bdc4af50193d6fa0bcf1439f655c4ad95bd245bea2c340eb464175f` |
| `c117e11d0` | `Ling-Stack-0.1.0-macos-arm64.zip` | `6516ec7565cd6d0eceb0dbd5ae3f81f9c02af9a7861d57348bab385a4bf67493` |
| `27fbd03f7` | `Ling-Stack-0.1.0-macos-arm64.dmg` | `c32908cd72a6ca81040bad8795b1e907f0e2375839e48e31863fd0c8b4b660d3` |
| `27fbd03f7` | `Ling-Stack-0.1.0-macos-arm64.zip` | `558b7636263f8f747b023ef85795c9177f96f0928e55bfc3812720e24bdf51da` |

Plugin `219e74a2c` produced the local 0.2.4 ZIP with SHA-256
`4a4d8f4959f8e3a564722b681eca82e823ad56c182607c7b3f4067f3bc63b20e`.
The binary in `a13af1692` failed to listen on all six managed socket paths
of 104–187 UTF-8 bytes. The binary in `219e74a2c` initialized, answered MCP
`ping` and removed the socket on exit on all eight paths, including 97 and
103 bytes. The managed MCP server listed 48 tools. Desktop admitted 36.
The standalone AppKit test recorded a single background click on the
fixture button and confirmed the change through accessibility.

On `c117e11d0`, `cb5e711e7` and `1c895de9c`, a deterministic chat protocol fixture exercised the same
native AppKit window read without a model request. The inline preview
matched the persisted Run capability, including all 36 approval decisions.
Cold start and Daemon restart each used one Driver 0.9.1 child. Restart
renewed the authority and replaced the child. Disabling Cua left zero
tools and no inline preview. During shutdown, late availability reports
logged `availability_daemon_unavailable`. On `cb5e711e7`, both launches
created the socket under a 134-byte path containing spaces and Chinese
characters. A late shutdown report also returned HTTP 503 on that build.
On `1c895de9c` the socket path measured 117 bytes. One approved
`get_window_state` call read the fixture's button label and produced a
920 × 524 image. All owned processes exited.

The standard `1c895de9c` ZIP and read-only DMG passed the fake-source,
window and primary-display preview checks. Electron delivered a first frame,
hid and restored the preview, then released capture. Each real capture run
also rejected requests without a valid grant. In a separate handoff check,
the 0.9.1 CLI identified exactly one window owned by the test process for
each capture target, including its replacement. The temporary CLI service used
`serve --no-permissions-gate` with an isolated home. Screen recording was
already granted to Electron. This verifies window identity and Electron
capture. With no plugin installed, the packaged runtime reported
`darwin_platform_adapter_not_installed`. Official 0.2.4 activation and
clean-machine permissions remain open.

The installed `1c895de9c` ZIP matched the source registry, all 55 catalogs
and 7,820 message keys. Across 56 launches, every locale persisted after a
restart. Changing the product language preserved the response language.
The Settings check found no clipped navigation or horizontal overflow.
The theme picker loaded its artwork from the packaged page.

The [continuity test](../../apps/desktop/tests/run-packaged-continuity-smoke.mjs)
reads `lingPluginResourceMode` from the packaged manifest. In on-demand
mode even an empty `browser-host` directory or dangling link fails the
layout check. In bundled mode the metadata must match the source executable
hash. The test records the installed hash separately because signing may
change the bytes. Missing mode metadata selects the legacy bundled layout.

For each build in the table, the installed DMG started the Desktop-owned Daemon. The ZIP passed the
[local App Server and Device Fabric checks](../design/platform/plans/ling-app-server-implementation-plan.md).
The packaged Daemon also ran with both the App Server WSS listener and
Mobile Remote Gateway enabled. The mobile SDK paired after PC confirmation,
reconnected after restart and lost its session on revocation (close code
4001). A new challenge returned HTTP 403 `device_revoked` before and after a
second restart. This used a software P-256 key and loopback TLS on one Mac.
Physical phone, Ling Server transport and independent host checks remain open.

All four builds passed five of six prerequisites. Among the 2,099 fixed Office
packaging inputs, 28 digests differed for `27fbd03f7` and 32 each for
`c117e11d0`, `cb5e711e7` and `1c895de9c`. The last two builds share the same
review inputs. On 2026-12-17 a clean temporary copy of `1c895de9c` with
the `cb5e711e7` proposal passed `desktop-prerequisites.mjs require`. The
toolchain and restricted runtime observations matched the original build.
Three tests checked the signing hooks, the catalog startup dependencies and
the digests of 2,100 packaging files and 15 native files. All five Desktop
TypeScript configurations passed. This check produced no new archives.
Independent review and maintainer adoption remain pending. The original
archives retain `releaseReady=false`.

## Chrome Native Messaging Host boundaries

Extension `0.1.2` recovers automatically after a Desktop restart or brief disconnection through
a persistent MV3 Alarm. The Host name is fixed at `com.lingstack.browser`; it only forwards
Chrome Native Messaging length frames between the extension and the daemon's private loopback
broker. It does not implement workspace selection, browser commands, model calls, or approval logic.

On-demand packages use an independently published Native Host. On restart, Desktop verifies the
selected user-level cache and registers the Host path. Formal acceptance uses the Chrome Web Store
extension and verifies Native Messaging auto-connect, existing workspace configuration, updates,
and offline rollback. See [Independent plugin packaging and distribution](../design/integrations/plugin-independent-packaging.md)
for plugin publication and cache trust. Development, build, and release instructions are in
[Ling for Chrome](https://github.com/ling-stack-org/ling-plugin-chrome-browser/blob/main/docs/RELEASE.md).

Compatibility packages keep the following in-package Host layout and checks:

- **macOS arm64:** Host at `.app/Contents/Resources/browser-host/`, executable and included in
  per-Mach-O Developer ID/hardened-runtime verification. Startup writes the user-level Chrome and
  Chromium `NativeMessagingHosts` manifest idempotently. After the app is removed, the remaining
  manifest must contain no credentials and may point only to paths that no longer exist inside the app.
- **Windows x64:** Host under `resources\\browser-host` in the private installation directory,
  included in app/NSIS hash and Authenticode checks. Startup writes the user-level manifest and
  HKCU Chrome/Chromium registry entries. NSIS uninstall removes Ling's two registry entries and
  manifest without touching other Hosts.
- **Source mode:** `ling-stack browser-host install|status|uninstall` is the only supported
  development Host lifecycle. The extension must not require a workspace, daemon URL, or pairing code.

Release evidence records Host version, Native protocol, extension version and ID, Host SHA,
extension-manifest SHA, extension-ZIP SHA, and the corresponding source commit. macOS structure
checks and private Windows native builds do not replace Developer ID/notarization,
Authenticode/SmartScreen, or clean-host installation/upgrade/uninstall acceptance.

The source repository is public, but Desktop does not yet have automatic application updates.
When GitHub Releases becomes the update channel, client integration, updater companion assets,
installation, upgrade, and signature acceptance must be completed. End-user filenames are:

```text
Ling-Stack-<version>-macos-arm64.dmg
Ling-Stack-<version>-windows-x64-setup.exe
checksums.txt
```

Future updater companion assets are:

```text
Ling-Stack-<version>-macos-arm64.zip
latest-mac.yml
Ling-Stack-<version>-windows-x64-setup.exe.blockmap
latest.yml
```

The product workflow requires macOS and Windows packages to contain locked Ling source builds
and a version-isolated provider-state contract. Permissions and acceptance status are not written
into the installer. The 0.9.1 Darwin lock covers the source-built provider. Package and
real-machine acceptance evidence must identify the tested Desktop and provider versions.

Windows upstream reference baseline:

```text
trycua/cua  cua-driver-rs-v0.9.1
SHA-256      a66991e51fa66d987b40a13fb22d170cc45f86a97a4de4373e1d6c49df9bdd10
```

The upstream release is `prerelease=true`, and neither reviewed Windows provider executable has a
PE certificate table. It may enter only the `internal` acceptance channel; public-release risk
and signature responsibility must be closed explicitly in the Windows publishing decision record.

## Local baseline for each commit

Desktop product languages follow the [Internationalization and Language Parity](../design/clients/internationalization-language-parity.md)
definition. A packaging candidate must carry all 55 registry-declared product locales offline,
English fallbacks, and the catalog source revision. The Web main window, Computer Use preview,
and Electron native recovery copy must use the same registry. Electron native-menu resources alone
do not prove that the Ling product UI supports a locale.

Language candidates must pass the package verifier. Record the locale-registry SHA, catalog source
revision, source commit, and app-bundle fingerprints as acceptance evidence. Before publication,
use the packaged `.app` to switch through all 55 locales. A dev server, source dictionary check,
or representative screenshot cannot replace this gate.

```bash
corepack pnpm --filter @ling-stack/desktop typecheck
corepack pnpm --filter @ling-stack/desktop build
corepack pnpm --filter @ling-stack/desktop verify:packaged-language-parity
corepack pnpm --filter @ling-stack/desktop accept:packaged-language-parity
corepack pnpm --filter @ling-stack/browser-host test
corepack pnpm --filter @ling-stack/browser-host build:native
corepack pnpm --filter @ling-stack/desktop verify:release-schemas
corepack pnpm --filter @ling-stack/web build
corepack pnpm --filter @ling-stack/web typecheck
corepack pnpm --filter @ling-stack/web lint
corepack pnpm --filter @ling-stack/web check:i18n
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm --filter @ling-stack/contracts test
corepack pnpm --filter @ling-stack/api-client test
corepack pnpm --filter @ling-stack/daemon test
node --test apps/desktop/tests/*.test.mjs
node --test \
  packages/contracts/test/computer-use.test.ts \
  packages/api-client/test/computer-use.test.ts \
  packages/daemon/test/computer-use-api.test.mjs \
  packages/daemon/test/computer-use-producer.test.mjs \
  packages/daemon/test/computer-use-registry-retention.test.mjs \
  packages/daemon/test/computer-use-run-integration.test.mjs \
  packages/daemon/test/cua-driver-preset.test.mjs \
  packages/daemon/test/cua-driver.test.mjs \
  packages/daemon/test/provider-health.test.mjs \
  packages/daemon/test/plugin-manager-api.test.mjs
corepack pnpm --filter @ling-stack/desktop exec playwright test --config tests/playwright.renderer.config.mjs
corepack pnpm --filter @ling-stack/web exec playwright test \
  e2e/app-shell-selectors.spec.ts e2e/desktop-computer-use-bridge.spec.ts e2e/workspace.spec.ts
node apps/desktop/tests/run-computer-use-smoke.mjs
node --expose-gc apps/desktop/tests/computer-use-performance-harness.mjs
node apps/desktop/tests/run-computer-use-smoke.mjs --real
node apps/desktop/tests/run-computer-use-smoke.mjs --display
corepack pnpm --filter @ling-stack/desktop performance:computer-use:real
corepack pnpm --filter @ling-stack/desktop exec electron tests/screenshot-app
git diff --check
```

The 2026-07-17 final pre-commit local matrix for the historical worktree passed: Desktop Node
**291/291**, PiP renderer **20/20**, Web E2E **35/35**, contracts **5/5**, API client **48/48**,
full daemon **629/629**, macOS release-focused **28/28**, and Windows acceptance/provider/release
focused **57/57**. The strict Ajv Draft 2020-12 validator passed all **11/11** collected
release-evidence schemas, including macOS verdict/performance positive and negative cases.
Desktop and Web production build/typecheck/lint/i18n, workspace typecheck/lint, and actionlint
also passed. The current Desktop artifact workflow is manual-dispatch only; PR and `main` pushes
do not automatically consume native runners or artifact quota.

These numbers are local engineering evidence for that historical diff, not release closure. The
fixed unsigned artifact hash below is marked `baseline @ e20777f5`; a final candidate must be
regenerated. None of this replaces Developer ID/notarization, clean-host TCC/capture-indicator/
VoiceOver, Windows interactive VM/provider/DPI/dual-screen/SmartScreen/Narrator/NVDA, hosted
signed CI, clean-machine lifecycle, external detached signatures, or real candidate-daemon
provenance.

The default performance harness is a fake-source baseline. `performance:computer-use:real` adds
ten Show/Hide cycles, a hidden-idle baseline, and 30 seconds of continuous per-process
track/CPU/working-set sampling in development Electron. Neither replaces signed-candidate TCC,
capture-indicator, WGC, UIA, provider-process, or release-budget evidence. A report's
`verdict.pass` proves only measurement and cleanup; release also requires
`releaseBudgetComparison.pass=true`.

The final current-host real MediaStream result on 2026-07-16 recorded first decoded frame
p50/p95 **168.09 / 177.84 ms**, Hide-to-release p50/p95 **2.16 / 3.65 ms**, active-preview
single-core CPU delta **0.21%**, working-set overhead **11,763,712 bytes**, ten-cycle Show/Hide
main-process CPU **6.04%**, app working-set growth **17,661,952 bytes**, and fake
ownership/crash-lane p95 **415.27 ms**. Twelve capture activations produced twelve source
enumerations while reusing one renderer document; `applyConstraints()` calls were **0**, and
window, renderer, process, track, timer, subscription, IPC, adapter-source, and raw-listener
residue were all **0**. This is a development-runtime budget comparison, not signed-release evidence.
residue were all **0**. This is a development-runtime budget comparison, not signed-release evidence.

## macOS unsigned project package

```bash
corepack pnpm --filter @ling-stack/desktop package:mac
desktop_version="$(node -p "require('./apps/desktop/package.json').version")"
hdiutil verify "apps/desktop/release/Ling-Stack-${desktop_version}-macos-arm64.dmg"
unzip -t "apps/desktop/release/Ling-Stack-${desktop_version}-macos-arm64.zip"
```

The unsigned job must verify:

- After Electron Fuses changes, the complete `.app` is re-signed with explicit ad-hoc identity
  `-` and passes `codesign --verify --deep --strict`. This proves only executable local structure,
  not Developer ID evidence.
- `CFBundleIdentifier=com.lingstack.desktop` and `CFBundleIconFile=icon.icns`; the arm64 bundle
  contains the submitted Ling icon bytes.
- The main executable and embedded provider are arm64 Mach-O only.
- The current baseline bundled Cua Driver contains only the manifest, MCP metadata, and README.
  Before embedding a macOS target, the workflow must verify the exact source/patch/toolchain lock,
  post-sign provider seal, binary, license, architecture, entitlements, state isolation, and the
  absence of a standalone app/updater script.
- No Developer ID authority or Team ID is present.
- Fake-source, real-window, and primary-display packaged-provenance smoke pass in the arm64 `.app`
  and mounted DMG.
- Cua native-window handoff passes in dev Electron and the arm64 `.app`. Electron source ID is a
  test oracle only; the Cua provider receives the Ling descriptor, PID, and `nativeWindowId`, not
  a title/front-window/z-order selection.

These packages are project candidates only; they are not Gatekeeper or TCC release evidence.
Historical universal/x64 hashes are no longer candidates. Every workflow must start from the
final DMG and regenerate `checksums.txt`; old filenames and SHA-256 values must not be reused.
An unsigned package is engineering evidence only and cannot support a signing, notarization,
SmartScreen, or release conclusion.

## macOS signed release

Run this section only after obtaining the Developer ID identity, Team ID, and notarization credentials:

```bash
codesign --verify --deep --strict 'apps/desktop/release/mac-arm64/Ling Stack.app'
spctl -a -vv 'apps/desktop/release/mac-arm64/Ling Stack.app'
xcrun notarytool submit <artifact> --wait
xcrun stapler validate 'apps/desktop/release/mac-arm64/Ling Stack.app'

node apps/desktop/tests/verify-macos-signed-candidate.mjs \
  --team-id <TEAM_ID> \
  --bundle-id com.lingstack.desktop \
  --app 'apps/desktop/release/mac-arm64/Ling Stack.app' \
  --dmg 'apps/desktop/release/Ling-Stack-<version>-macos-arm64.dmg' \
  --zip 'apps/desktop/release/Ling-Stack-<version>-macos-arm64.zip' \
  --output apps/desktop/test-results/macos-signed-candidate.json
```

The verifier checks Developer ID, Team ID, and hardened runtime per Mach-O; read-only mounts and
unpacks the DMG and ZIP; re-verifies the single Ling app; and binds the arm64 main executable,
bundle-tree fingerprint, and CDHash to the standalone app. Missing arm64 app/DMG/ZIP, extra
Intel-only or universal candidates, or inconsistent archive contents must not produce
`signedCandidateEvidence=true`. Report artifact paths are relative to the candidate-report
directory and must remain relative when copied to a clean `release/` host; signing must not depend
on the absolute host path.

The dedicated clean-machine matrix covers Screen Recording denied, prompt, granted, revoked, and
re-granted states; window/display capture; source-ended events; descriptor revision; Desktop
restart; track release; and the system capture indicator. Scripts must not call `tccutil`.
Manual authorization changes must return to granted before the case ends, and the complete
transition sequence must be recorded.

Each TCC case uses `run-macos-tcc-acceptance.mjs` to produce standalone JSON. For macOS 13/14/15/26
on arm64, every declared cell has denied/prompt/granted/revoked evidence, for 16 initial cells in
total. Reports bind `host.macosVersion`, normalized `host.macosMajor`, host architecture, actual
execution architecture, and candidate executable SHA. The finalizer recomputes the major from
the host's `sw_vers` output. A single host or OS cannot stand in for
another major. The target host reruns the full signed-candidate verifier rather than trusting a
PASS value in an editable report. A granted cell also needs independent window/display
capture-indicator, AX, AppKit input, Chromium/Electron background-input, cursor, and SkyLight
evidence, two real smoke runs, and two consecutive Desktop launch/recovery runs with the same
signed executable projection.

For revocation, run:

```bash
node apps/desktop/tests/run-macos-tcc-revocation.mjs \
  --executable '<Ling Stack executable>' \
  --signed-candidate-report '<candidate.json>' \
  --operator '<name>' \
  --capture-indicator-evidence '<revocation recording>' \
  --output '<revocation-macos-major-architecture.json>'
```

The runner starts signed display capture and reports READY. The operator revokes permission in
System Settings and presses Enter after the capture indicator clears. Desktop must observe
source-ended/permission failure without stopping the runtime (`stopRequestCount=0`); the operator
then re-authorizes in the same cell, and Desktop must restart the child and pass health, live
capture, and background-input smoke again. The revocation schema binds active → revoked →
re-granted/recovered in order, including capture-indicator cleanup, child-generation changes,
and capability recovery. Missing or out-of-order stages, setup errors, probe errors, and smoke
exceptions must be written atomically as `verdict=FAIL`.

Generate signed performance for each architecture:

```bash
node apps/desktop/tests/run-macos-signed-performance.mjs \
  --executable '<Ling Stack executable>' \
  --signed-candidate-report '<candidate.json>' \
  --output '<signed-performance-arm64.json>'
```

The producer alternates fake baseline and real capture on the same signed executable, reads local
first-frame telemetry, and samples process CPU/RSS during the stable hold. Output includes the
candidate, executable, host, producer-script hash, at least three rounds of raw logs, and release-budget comparison.

Finalize all macOS evidence with:

```bash
node apps/desktop/tests/finalize-macos-signed-acceptance.mjs \
  --input <macos-evidence-manifest.json> \
  --output apps/desktop/test-results/macos-signed-acceptance.json
```

The finalizer reruns the candidate verifier, reads and recomputes nested SHA-256 values, verifies
the 16 TCC permission semantics by macOS major and execution architecture, and checks host/
execution cells, smoke/restart/revocation/provider logs, and capture-indicator references. The
manifest, schema, and finalizer reject report-path/digest reuse, missing or mismatched majors,
and coverage gaps. A finalizer that indexes only two-phase revocation does not close the bundled
provider gate; it must verify revoked → re-granted ordering, child restart, and recovered
capability for every cell. Each DMG/ZIP requires a `notarytool` `Accepted` JSON log whose job ID
binds to the artifact SHA. Signed performance must bind the candidate executable, producer, and
raw cycle logs. See the [macOS signed acceptance schema](evidence/macos-signed-acceptance.schema.json).

The local finalizer always emits `MANUAL_REVIEW_REQUIRED`; a caller-supplied trusted callback or
hand-written `{path, sha256}` does not promote it. Final promotion is a separate process that
recomputes the evidence digest and verifies a detached signature using the reviewer key fixed by
release policy. The schema requires PASS attestation, `trusted_external_signature`, verifier, and
key ID; a hand-written `PASS/true` or `{path, sha256}` is not evidence. The macOS release harness binds every participating script to its recorded Git blob and
current working-tree bytes and hash, even when a file is marked `assume-unchanged`. TCC,
revocation, and signed-performance reports must bind the candidate they invoke. This local binding
does not replace external detached-signature review.
does not replace external detached-signature review.

## Windows providers and artifacts

### Current external/unsigned baseline

First verify the provider in a temporary directory without running the upstream installer or
changing the global `PATH`:

```powershell
node apps/desktop/tests/verify-windows-cua-driver-provider.mjs `
  --output-dir "$env:RUNNER_TEMP\ling-cua-driver-rs-v0.9.1"
```

In an unlocked Windows x64 interactive session, run real smoke again:

```powershell
corepack pnpm --filter @ling-stack/desktop smoke:computer-use:windows-provider
```

The smoke must call `health_report`, obtain the unique HWND by exact PID, and verify:

1. Descriptor → Electron `window:<HWND>:...` source mapping.
2. First frame, Hide, and Show.
3. Descriptor-revision replacement; an ended old window must not affect the new window.
4. A closed target window enters bounded stalled state while runtime remains running.
5. Desktop restart, DPI, dual-screen, minimized, protected, and capture-excluded window behavior.

Unsigned NSIS/fake smoke on a hosted runner proves packaging only; it cannot close the VM gate.
The workflow requires unpacked smoke, silent install, installed smoke, and silent uninstall.
Installer evidence exists only after those steps actually run and still cannot replace an
interactive provider VM. Record the provider's Authenticode/SmartScreen status separately;
archive SHA and PE-architecture checks are not signing conclusions. The unsigned hosted workflow
uploads diagnostic JSON after install/uninstall preflight. Missing dual displays, NVDA, or state
retention make the candidate `BLOCKED` without making an unsigned job fail merely for the expected
blocker; contradictory residual evidence still fails. `Preflight.summary.status=PASS` is not full release PASS.

### Windows official-cache development smoke

The Desktop candidate workflow accepts `windows_catalog_smoke=true` alongside
`plugin_mode=on-demand` and `catalog_managed_cua=true`. The Windows job checks for an unlocked
interactive session, verifies the canonical catalog signature through the installed Desktop daemon,
installs Cua Driver into a fresh profile, and runs the installed Desktop smoke. See
`windows-official-cua-smoke.json` in the job's evidence artifact for the session and result.
If the runner has no unlocked interactive desktop, its result is `blocked`.

On an unlocked Windows x64 desktop, install the Desktop candidate that reports
`cuaDriverProviderSource: official-cache` and `cuaDriverProviderSigningTier: unsigned_dev`.
Use its matching source checkout and a new Ling profile. In PowerShell, set the installed
executable path and start Desktop in that profile.

```powershell
$env:LING_STACK_HOME = Join-Path ([IO.Path]::GetTempPath()) ("ling-official-cua-" + [guid]::NewGuid())
$env:LING_DESKTOP_SMOKE_EXECUTABLE = 'C:\path\to\installed\Ling Stack.exe'
$seedDesktopProfile = Join-Path $env:LING_STACK_HOME 'desktop'
Start-Process -FilePath $env:LING_DESKTOP_SMOKE_EXECUTABLE -ArgumentList ('--user-data-dir="{0}"' -f $seedDesktopProfile)
```

Open Plugins, install Cua Driver from the built-in catalog, and exit Desktop. In the same
PowerShell session, build the smoke runner's workspace dependency and run the installed-package
smoke. Once the cache has been populated, the smoke can run offline.

```powershell
corepack pnpm --filter @ling-stack/core build
node apps/desktop/tests/run-windows-provider-smoke.mjs --official-cache
```

The smoke verifies the cache with Ling's built-in Ed25519 runtime key. On initial launch and
restart it binds the executable path, executable, lock and seal digests, child identity, and
PID/HWND ownership to Desktop's current daemon lease. It exercises live capture, replaces the
target, and checks that closing either target has the expected effect. Retain the emitted JSON
and success marker as evidence for the open-source Windows runtime.

The installed lifecycle check blocks outbound HTTPS for its test installation
with a temporary Windows Firewall rule. It verifies that the packaged daemon
cannot fetch the official catalog, then rolls back and restarts with the same
rule active. The runner removes the rule after the check.

### Bundled target profiles

Windows Setup installs only Ling's `cua-driver.exe` as a versioned private helper under
`resources/providers/.../payload/`. It does not register a second application, modify `PATH`,
create a Start-menu entry or service, or provide a standalone uninstaller/updater. Acceptance
must check the final Setup payload, the absolute installed path, and Electron's actual spawn path;
a provider in a runner's temporary directory is not bundled.

- `unsigned_dev + development`: source build, final-byte seal, resource layout, and explicit
  development startup may be verified; there is no trusted catalog and no promotion verdict.
- `test_signed_internal + internal`: an external harness provisions the root of trust in an
  isolated VM, signs the installer/app/uninstaller/provider/catalog with real Authenticode, and
  runs standard capabilities, MCP, Job Object, install/upgrade/uninstall acceptance. The maximum
  output is `INTERNAL_TEST_PASS`, with `releaseReady=false`.
- `production_signed + production`: regenerate from the approved clean pre-sign payload and
  enforce the formal Publisher/certificate/RFC 3161 policy. Overwriting, appending, or promoting
  test-signed PE bytes is prohibited. Only this profile may enter public promotion.

The test root and PFX must not enter Ling Setup, and Ling must not import the user trust store.
`ephemeral-ci` deletes the test root or rolls back the VM after each job;
`managed-internal` is allowed only on a dedicated isolated QA image/VM managed by an external PKI.
Neither may enter a general image or production chain. Candidate self-reported tier/channel is
not trusted: the verifier derives the lowest tier from the governed installer, installed main PE,
uninstaller, provider, and catalog tuple. Mixed or duplicate signatures, a test root in an
internal/production tuple, an unsigned governed member, or an unexpected executable in the
private provider payload fails closed. The development tuple must derive all governed PEs as
`unsigned_dev` and contain no catalog. Electron/Chromium vendor DLLs follow existing Electron
Builder policy and receive a separate normalized hash/signer inventory; this design does not
silently enable `signDlls`. Authenticode `Status=Valid` is not SmartScreen reputation or WDAC/App Control acceptance.

### Bundled full evidence and handoff contract

The live contract uses candidate manifest v4, release policy v3, review/build attestation v2,
release verification v2, internal verification v1, and immutable cell/matrix schemas. The TryCua
release tuple is provenance only; runtime trust binds the final private main PE, provider seal,
signed catalog, Setup/app/uninstaller, and observed Authenticode signer. The standard package
must not contain `cua-driver-uia.exe` or another provider executable.

The protected release workflow creates the handoff in two steps. First, start from a clean
candidate commit, approved policy, pre-sign provider, final artifacts, signing observations, and
vendor-native inventory to generate candidate v4:

```powershell
node apps/desktop/tests/produce-windows-acceptance-handoff.mjs `
  --candidate-source <candidate-production-input.json> `
  --release-policy <windows-release-policy-v3.json> `
  --repository-root <clean-candidate-repository> `
  --git-executable <absolute-trusted-git.exe> `
  --candidate-output <windows-candidate-manifest-v4.json>
```

`candidate-production-input.json` uses `schemaVersion=1`,
`kind="ling.windows.candidate-production-input"`, and contains:

- `preSignProvider.path` and `auditOnlyUiAccess.path`;
- `daemonPayload.strategy/treeSha256`;
- `artifacts` for `lingApp`, `lingInstaller`, `lingUninstaller`, `provider`, `providerSeal`,
  and `providerCatalog`. Except for the seal, each item contains source-relative `path`, final
  package `relativePath`, and observed `authenticodeStatus/signerSubject/certificateSha256/
  timestampStatus`;
- sorted `vendorNativeInventory`; every item contains a source-relative path, in-package
  `relativePath`, and observed signature. Unsigned vendor files must explicitly use
  `NotSigned + null` signer rather than being omitted.

`requiredEvidenceKinds` is the fixed set `accessibility`, `display`, `install-lifecycle`, and
`provider-runtime`; unknown values, missing items, or spelling drift fail. The producer copies
each vendor-native file into the handoff candidate app tree and recomputes its digest; copying
only a manifest is insufficient. All paths are relative to the JSON file. Absolute paths, `..`,
symlinks, and non-ordinary files are rejected. The producer recomputes every SHA and requires the
governed signer to match policy; Windows Full reruns these checks independently on the installed candidate.

After each policy cell, the second step recalculates the candidate, rejects artifact drift, copies
the exact candidate/policy/artifacts/attachments, clones the exact clean commit, and atomically
publishes a new handoff root. `windows-acceptance-evidence-map.json` uses
`schemaVersion=1`, `kind="ling.windows.acceptance-evidence-map"`, and a `cells` array in exactly
the policy's order. Each cell's `manualEvidence` lists `windowsVersion`, `display`, `narrator`,
`nvda`, and map-relative JSON paths for `smartScreen` and `installLifecycle`. `smartScreen` is
`null` for an internal profile and required for production. Attachments are copied and re-hashed;
the same file or digest may not be reused across evidence kinds or cells.

```powershell
node apps/desktop/tests/produce-windows-acceptance-handoff.mjs `
  --candidate-source <candidate-production-input.json> `
  --release-policy <windows-release-policy-v3.json> `
  --repository-root <clean-candidate-repository> `
  --git-executable <absolute-trusted-git.exe> `
  --candidate-manifest <windows-candidate-manifest-v4.json> `
  --evidence-map <windows-acceptance-evidence-map.json> `
  --output-root <new-handoff-root>
```

Publish the handoff once; it is immutable. Use an exclusive `mkdir` claim for the root, move content item by
item, and move `handoff-index.json` last as the ready boundary. Empty directories created by a
crash or concurrent run must not be overwritten; reruns use a new path. The producer requires at
least Node 22.0.0, PowerShell 7.4.0, and Git 2.45.0. The Full runner verifies these versions
before candidate operation. Output root, candidate, cell, matrix, and verification paths all use
exclusive creation, and reruns use a new path and `runId`. Windows operators execute each cell only with:

```powershell
& <handoff-root>/repository/apps/desktop/tests/run-windows-acceptance.ps1 `
  -HandoffManifest <handoff-root>/cells/<cell-id>.json
```

After Setup installation, the runner reads provider, lock, seal, and catalog only from Ling's
private resource path. It rejects `PATH`, an old CuaDriver installation, a UIAccess helper, any
additional distribution/platform/payload member (including EXE, DLL, data file, directory,
symlink), a bad signer/hash, or an untrusted uninstaller. The installed verifier parses the
source lock/seal tuple and uses trusted Windows `Test-FileCatalog` and Authenticode to verify each
current-payload member, requiring the candidate pre-sign SHA, source-lock digest, and binary SHA
to agree. Packaged Desktop smoke removes legacy provider-command overrides, starts the daemon,
and runs daemon `enable` to establish the Desktop generation lease. The daemon must return
`bundled_embedded + ready`, seal/catalog digest, and a non-empty tool list. Desktop
must observe runtime-eligible package authority, the Win32 platform owner, the ready child, and an
absolute path under `resources/providers/.../payload/ling-cua-driver.exe`. After activation, the
bridge token asks the daemon to verify the provider target; the current-generation child answers
`list_windows`, matching the test-owned PID/HWND. The proof binds Desktop instance/epoch,
generation, seal/catalog digest, child PID, child nonce digest, absolute path, and target. Repeat
after restart: watch the old PID exit before requesting the new child. A new Desktop generation
may start at `1`; complete authority-tuple rotation, not a cross-process monotonic integer, is
the criterion. A helper descriptor identifies the capture target only; it cannot replace bundled
resolver, daemon tool exchange, child/readiness evidence. Recheck every documented installed
vendor-native hash and Authenticode observation. A clean uninstall after a main-process failure
must match both policy signer and candidate-uninstaller hashes. After cleanup, emit an immutable
`MANUAL_REVIEW_REQUIRED + releaseReady=false` report.

After all cells complete, the protected workflow indexes candidate/policy digests and the candidate
commit through `finalize-windows-signed-acceptance.mjs`. The finalizer requires exactly one policy,
rehashes every manifest/report/attachment, and rejects missing, extra, duplicate, cross-cell,
symlink/reparse, or tuple/harness drift. The matrix cannot self-promote. Role-mutually-exclusive,
policy-pinned detached signatures then drive the profile-aware verifier:

- `verify-windows-internal-attestations.mjs` accepts only `test_signed_internal + internal` and
  emits at most `INTERNAL_TEST_PASS`, `releaseReady=false`, and `production_signing_required`.
- `verify-windows-release-attestations.mjs` accepts only `production_signed + production` and
  emits `RELEASE_PASS` / `releaseReady=true` only after all production gates pass.

Detecting an installed screen reader, two displays, or Authenticode `Status=Valid` is not enough.
The current macOS development host lacks `pwsh`, so it validates only the Node static contract;
PowerShell parsing/runtime, a real test-signed Setup, and the Windows VM matrix remain hosted or
managed by Windows operators. The first installer is per-user; an all-users package remains a
separate artifact and acceptance channel.
separate artifact and acceptance channel.

## Clean-machine order

### macOS bundled embedded target

1. Verify Ling artifact checksums, architecture, bundle/app identity, source/patch/toolchain lock,
   post-sign provider seal, exact entitlements, and the outer code-resource seal.
2. Install Ling into `/Applications`; perform the first TCC authorization only after copying the
   app from the mounted DMG.
3. Do not install Cua Driver separately. Confirm `0.9.1 (Ling build 1)` is spawned directly by
   Electron main; the daemon establishes one long-lived MCP client within the same lease generation.
4. Use `health_report({"skip":["bundle_identity"]})` and `check_permissions({"prompt":false})`
   to verify protocol, core health, host attribution, and live capture; System Settings should
   show only Ling.
5. Write bundled configuration and restart. Confirm versioned `CUA_DRIVER_STATE_HOME` is active
   and existing external `~/.cua-driver` bytes are unchanged.
6. Run real-source smoke: first frame, Hide/Show, Close-without-Stop, Stop ACK, and source-ended.
7. Verify AX, capture, AppKit, Chromium/Electron background input, cursor, SkyLight failure behavior,
   and cleanup.
8. Restart Desktop and verify lease generation, provider restart, projection replay, and hidden status.
9. Upgrade and roll back the complete Ling artifact, verifying versioned provider and isolation
   directories plus clear TCC recovery behavior.
10. Uninstall Ling and document provider/proxy orphan-process, cache, and user-data retention policy.

### Windows bundled standard-tier internal candidate

1. Check artifact checksum, x64 architecture, app/NSIS identity, the
   `test_signed_internal + internal` policy, and all actual signatures. Confirm the test trust is
   provisioned by an external harness and is not included in Setup.
2. Install Ling; do not install Cua Driver separately. Confirm the packaged `0.9.1 (Ling build 1)`
   main-provider post-sign seal and signed resource catalog are valid. `cua-driver-uia.exe` must
   not be in the standard package; the candidate manifest records provenance only.
3. Confirm Electron main spawns `cua-driver.exe mcp --embedded --host-bundle-id com.lingstack.desktop`
   in the same non-zero interactive session. The Rust child creates a non-inheritable
   `KILL_ON_JOB_CLOSE` Job Object; Desktop terminates it through the held child handle, never by
   numeric PID or `taskkill /T`.
4. Activation verifies the current MCP child's `ling/managed_readiness`, PID/memory nonce,
   host/provider Medium integrity, session/input desktop, Job Object, UIA runtime, and D3D/WGC
   API. Windows acceptance and independent verification must then exercise a test-owned UIA target,
   ordinary input, and a real WGC frame. One-shot diagnostics or upstream `session_active` must
   not be used to mark the runtime ready.
5. Verify ready → lock/disconnect → lease/tool revoke → `interactive_session_required` → unlock →
   fresh child/generation → ready. Invalidate the old child, lease, readiness, and late notifications;
   PiP must not restart automatically merely because the provider recovered.
6. Confirm the per-user/asInvoker candidate's `standard` integrity coverage. Elevated/UWP pixel or
   SendInput requests return `cua_windows_uiaccess_required`; the LocalAppData helper must not
   impersonate UIAccess.
7. Run real-source, Desktop/daemon-restart, DPI/dual-screen, Narrator/NVDA, tuple upgrade/rollback,
   uninstall, and zero-process/pipe/state-residue checks.
8. Windows operators generate and sign internal evidence. The profile-aware verifier emits at
   most `INTERNAL_TEST_PASS` / `releaseReady=false`; local or non-Windows CI cannot self-sign it.
9. For `ephemeral-ci`, remove the test trust or roll back the VM. For `managed-internal`, record
   the dedicated QA image/VM and external-PKI lifecycle. In both cases, prove that Setup and the
   installation directory contain no root certificate or PFX.

### Windows production candidate

1. Rebuild from an approved clean pre-sign `production_signed + production` tuple. Do not reuse
   test-signed final bytes, candidate manifests, or SmartScreen/WDAC evidence.
2. Verify the official Publisher and certificate for app, uninstaller, NSIS, provider, and catalog,
   including SHA-256, Code Signing EKU, RFC 3161 timestamp, and tier/channel consistency.
3. Repeat all bindings against final bytes, installation paths, build/DPI/display support,
   Narrator/NVDA, and lifecycle release cells.
4. Bind SmartScreen evidence to the exact candidate, time, VM, MOTW, network, and policy. A WDAC/
   App Control claim must bind exact policy id/version/hash/enforcement mode.
5. An independent reviewer/build-attestor verifier may emit `RELEASE_PASS` / `releaseReady=true`
   only after all checks pass.

## Production release closing conditions

If any item below is missing, public release status remains `release-blocked`. These conditions do
not prevent the Windows test-signed bundled implementation from receiving `INTERNAL_TEST_PASS`:

- Windows x64 interactive-VM real-source evidence;
- macOS signed TCC and capture-indicator evidence;
- macOS 13/14/15/26 signed installed-app provider/SkyLight evidence for every declared architecture cell;
- Developer ID, notarization, Gatekeeper, and strict macOS signature verification;
- locked source patch/toolchain, post-sign provider seal, exact entitlements, and state-isolation evidence;
- production Authenticode/RFC 3161/SmartScreen/signed NSIS and any declared exact WDAC policy evidence;
- clean-machine install/update/uninstall evidence;
- a signed packaged real-MediaStream performance report meeting release budgets;
- hosted CI execution and artifact retention;
- VoiceOver, Narrator, and NVDA real-platform acceptance;
- external detached-signature verification for the macOS reviewer and Windows reviewer/build attestor;
- a clean candidate commit with deterministic signed-daemon-tree fingerprint, or equivalent signed provenance for embedded daemons.

All of these external gates remain open: Apple Developer ID/notarization/Gatekeeper; locked
source-patch/toolchain and post-sign provider seal; clean-host TCC denied/prompt/granted/revoked;
macOS 13/14/15/26 statement cells and system capture indicator; Windows x64 interactive
VM/provider/DPI/dual-screen; production Authenticode/SmartScreen/signed NSIS; hosted signed CI;
clean-machine install/update/uninstall; VoiceOver/Narrator/NVDA; external detached signatures;
and real candidate-daemon provenance.
