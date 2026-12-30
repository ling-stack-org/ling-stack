# Independent plug-in packaging and distribution

## state

Office Documents, Ling for Chrome, and Cua Driver maintain their sources, builds, and release instructions in their own repositories. This repository provides macOS and Windows development archives for PDF Documents and Office Processing. GitHub Desktop releases build the on-demand profile by default for macOS arm64 and Windows x64. The `bundled` profile is available for compatibility comparisons.

| Plug-in | Independent repository responsibility | Ling main repository responsibility |
| --- | --- | --- |
| [Office Documents](https://github.com/ling-stack-org/ling-plugin-office-documents) | Apple Events and Excel COM helper, native build and publish documents | File-level Office tools, approvals, `ling.office.driver.v1` hosting, recovery and interface |
| Office Processing (`official:office-processing`) | OfficeParser, DOCX/XLSX/PPTX parsing, generation and editing runtime archives | Attachment entry points, `ling.document-processing.v1` hosting, permissions and state |
| PDF Documents (`official:pdf-documents`) | PDF.js, page rendering, OCR, PDF workers and macOS/Windows runtime archives | Attachment entry points, `ling.document-processing.v1` hosting, permissions and state |
| [Ling for Chrome](https://github.com/ling-stack-org/ling-plugin-chrome-browser) | Manifest V3 extension, Rust Native Host, Chrome Web Store documentation and assets | Native Messaging registration, trusted host path, pairing, tool authorization and sessions |
| [Cua Driver](https://github.com/ling-stack-org/ling-plugin-cua-driver) | Upstream versions and patches, provider builds, reproduction and improvement evidence, third-party licensing | Desktop process supervision, platform trust, approvals, leases and system permissions |

## Packages and directories

The official plug-in package is `.ling-plugin.zip`, which contains `.ling-plugin/plugin.json`, `.ling-plugin/checksums.json` and `.ling-plugin/provenance.json`. The manifest fixes the plugin ID, version, artifact ID, platform and architecture. Run files, licenses, and other payloads within the package are itemized with SHA-256 records.

Desktop reads `catalog.json` and `catalog.sig` from the `official-plugin-catalog` branch through daemon, and uses the built-in Ed25519 directory public key to verify the signature. daemon selects packages by Ling version, system, architecture, and channel. Downloads use HTTPS, and GitHub Release redirects are limited to its asset service. The daemon verifies archive size, SHA-256 and individual package signatures. The native package also has a running file manifest signature, and Desktop can be re-verified offline.

`LING_PLUGIN_CATALOG_FILE` supports testing the market presentation and installation process using a local development directory. Custom catalog URLs, public keys, and local artifact directories are limited to source development and tests. Packaged Desktop clears these environment overrides, rejects in-process overrides, and uses the official catalog URL and embedded public keys for native cache verification.

## native runtime

The daemon verifies the archive signature and decompresses it to the staging directory, verifies the ZIP path, file-by-file summary, manifest identity and version compatibility, and then publishes the native package to the user-level cache.

```text
~/.ling-stack/plugins/cache/host/official-remote/<plugin>/<version>/<platform>/<arch>/<digest-prefix>/
~/.ling-stack/plugins/cache/host/current/<plugin>.json
```

Select records to save the current version and the previous version in the same atomic replacement. Recheck packages, platforms, and Ling versions before rolling back. When the user exits normally and then restarts Ling, Desktop verifies the selected version of the running file offline and takes over the new process. The workspace reads the version and rollback status of the same user-level signed package, and each saves the plug-in enablement status, authorization, and auditing. The plugin still needs to be enabled in the workspace after installing the package for the first time.

The Office helper and Chrome Native Host prefer verified caches. Compatibility builds can also use their bundled copies. A Desktop build with the Cua Driver catalog policy validates the signed runtime inventory and keeps that inventory in memory. It rechecks the provider files against those digests before spawning. The macOS policy checks the binary's ad-hoc signature, architecture and deployment target. For an open-source Windows catalog provider, Desktop checks the authenticated x64 PE bytes for the pinned `asInvoker` manifest, disabled UIAccess and an empty certificate table. The package must omit the Windows integrity catalog. The provider runs under Desktop's system permissions, interactive session, process isolation and leases. Desktop starts the managed catalog provider only from a verified cache.

## release

- `GET /plugins/catalog` Get the verified directory and the official package matching the native platform, architecture and Ling version.
- `POST /plugins/:id/install-remote` Install the initial version or update to the specified version.
- `POST /plugins/:id/check-update` returns the current version and the latest matching version.
- `POST /plugins/:id/rollback` Recheck and restore the cached previous version.

`scripts/plugins/package-plugin.mjs` and `generate-catalog.mjs` provide local development tools. Producer repositories release fixed versions. The Official plugin catalog workflow of the main repository uses `LING_PLUGIN_ARTIFACT_PRIVATE_KEY` and `LING_PLUGIN_CATALOG_PRIVATE_KEY`. Select `verify-keys` in `main` to pre-check whether the two private keys match the client's built-in public key.

The default `assemble` operation downloads both platform ZIPs and their `.zip.json` sidecars from the Office Documents, Chrome, and Cua Driver releases pinned in `sources`. Each sidecar must declare the `stable` channel and match the asset URL, size, digest, and Ling version constraints. When `publish=true`, the workflow writes the catalog and its signature in one branch commit. PDF Documents and Office Processing have development archives. Both still need producer integration with this workflow. [Catalog workflow](https://github.com/ling-stack-org/ling-stack/actions/workflows/plugin-release.yml)

```json
{
  "official:office-documents": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:chrome-browser": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:cua-driver": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } }
}
```

To retain an earlier version for installation followed by update and offline rollback, provide an array of distinct release pins for that plugin. Each pin must satisfy the same tag, source, and asset checks. All versions of Cua Driver in one catalog snapshot use the same provider signature policy.

For Cua Driver v0.2.2 and v0.2.3, the collector requires `"provider": { "revision": "0.8.3-ling.1", "lockSha256": "3c61056f81b8b453b0c063239c984cf2865a00c8f2540929e67706da1674fe34" }` in each pin with the corresponding source commit and both reviewed asset digests. The source commits are `c3fcbcbe52e83f2c91548d5ec952c212c6de3dfa` for v0.2.2 and `004638a31d0fcad32c6ebc9706ee180ef3392f74` for v0.2.3. The collector checks the source and archive lock against the pin. Desktop uses the selected catalog version and requires the reviewed lock digest for Driver 0.8.3.

Plugin v0.2.4 uses Driver 0.9.1. Some catalog-managed Desktop 0.1.0 builds look only under `0.8.3-ling.1`. The official collector therefore requires a `minLingVersion` greater than `0.1.0` in both the manifest and sidecar for the 0.9.1 runtime. Use the first Desktop release verified with the new runtime path. Retain the v0.2.3 pin in the same development catalog so 0.1.0 clients can still install it. The Daemon selects the newest compatible artifact and rejects explicit requests outside the version range. [Desktop compatibility evidence](../../release/desktop.md)

Release records include the observed OS signature status, runtime results, third-party licenses, and source evidence. The catalog verifies each Cua Driver archive against the lock at the pinned source commit. For the open-source distribution, the runtime seal records the locked ad-hoc macOS binary or unsigned Windows PE. Ling authenticates the catalog, the archive and the installed runtime inventory with Ed25519. A Cua Driver package with a production platform signature follows its separate publisher verification policy and includes the signed Windows integrity catalog on Windows.

## candidate build evidence

- Using an isolated user configuration, local development directory, and temporary package signing, Office candidates go through first install, update, reread, and offline rollback in a real daemon. The macOS helper responds to `driver_status` at all three stages. Update tests to use another archived version of the same helper. The preflight for the macOS candidate helper recognizes that Excel 16.91 is running and returns `permission_required`. The signed version still needs to be authorized by system Automation and accepted by actual workbook operations. Automated regression covers empty workspace installation, cross-workspace display and rollback, preserving workspace enabled state, and cache tamper rejection.
- The macOS candidate package for Ling for Chrome validates Native Messaging auto-connection, all six browser tools, pause recovery, and disable and re-enable in an isolated configuration of real Chrome. The 0.1.2 released by the Chrome Web Store is consistent with the executable code and pop-up files of the candidate archive. The differences are in the four icons, update address and store metadata. Store-installed extensions still need to be accepted together with an officially signed Native Host. [Chrome Build Candidate](https://github.com/ling-stack-org/ling-plugin-chrome-browser/actions/runs/45081594739) · [Chrome Web Store](https://chromewebstore.google.com/detail/ling-for-chrome/mbmlnnfhebclljonhedpjghbhibfapei)
- The public `v0.1.1-dev.1` macOS arm64 plugin archive was also installed into an isolated temporary cache. Its extracted Native Host and extension ZIP passed Native Messaging auto-connect, Chrome restart reconnect, pause and resume, all six browser tools, disable, and re-enable. This remains unsigned development evidence and does not close the stable catalog gate. [Installed-package evidence](../../release/evidence/chrome-installed-plugin-native-messaging-20261130.json) · [Chrome development release](https://github.com/ling-stack-org/ling-plugin-chrome-browser/releases/tag/v0.1.1-dev.1)
- On 2026-11-30, the Office Documents `v0.1.0-dev.1` and Ling for Chrome `v0.1.1-dev.1` macOS arm64 and Windows x64 archives passed their Release `SHA256SUMS.txt` checks, ZIP integrity checks, manifest identity, provenance and runtime checksum inventory checks. The Cua Driver `v0.2.0-dev.1` macOS arm64 and Windows x64 pre-sign archives and their release checksums passed the same download and archive checks. The catalog and artifact signing-key check also passed in [workflow run 46497949298](https://github.com/ling-stack-org/ling-stack/actions/runs/46497949298). These are development and pre-signing records; they do not close the platform-signature, provider-seal or stable-catalog gates.
- An independent review of Cua Driver checked source code commits, patches, binary digests, and two platform locks against four original archives. The new lock completes native reconstruction and MCP probes on four independent runners, and the 7 stable files of macOS and 8 stable files of Windows are consistent one by one. Windows probes cover Medium integrity, state directory user ACLs, link denials, and configuration persistence. Release documents to record the source of this batch of pre-signing products and subsequent platform signing steps. [Cua Driver Release Document](https://github.com/ling-stack-org/ling-plugin-cua-driver/blob/main/docs/RELEASE.md)
- Cua Driver's native workflow generates pre-signing archives from two reverified builds, complete with SHA-256 receipts for locks and payloads. The independent repository's `seal:release` generates a provider seal from a formal signature and an audited lock, and rechecks the seal and platform signature when packaging. Windows also verifies the integrity of directory coverage executables and seals them. [Archive before signing](https://github.com/ling-stack-org/ling-plugin-cua-driver/pull/8) · [Seal generation](https://github.com/ling-stack-org/ling-plugin-cua-driver/pull/9)

### Independent plug-in development and pre-release

Before downloading, you can check the source code submission, platform signature status and verification files in each Release. The following table records the bytes of the release archive, the GitHub asset size and SHA-256 are consistent with the local release archive.

| Pre-release | Archive | macOS arm64 (bytes) | Windows x64 (bytes) |
| --- | --- | ---: | ---: |
| [Office Documents v0.1.0-dev.1](https://github.com/ling-stack-org/ling-plugin-office-documents/releases/tag/v0.1.0-dev.1) | `.ling-plugin.zip` | 61,262 | 29,514,899 |
| [Ling for Chrome v0.1.1-dev.1](https://github.com/ling-stack-org/ling-plugin-chrome-browser/releases/tag/v0.1.1-dev.1) | `.ling-plugin.zip` | 290,624 | 189,875 |
| [Cua Driver v0.2.0-dev.1](https://github.com/ling-stack-org/ling-plugin-cua-driver/releases/tag/v0.2.0-dev.1) | Before signing `.tar.gz` | 6,690,425 | 7,140,210 |

Development kits for Office and Chrome are available for trial use in source code environments. Cua Driver's pre-signing archives preserve the audited build inputs. The official catalog selects reviewed stable assets with matching producer sidecars.

The open-source producer releases include [Office Documents v0.1.2](https://github.com/ling-stack-org/ling-plugin-office-documents/releases/tag/v0.1.2), [Ling for Chrome v0.1.2](https://github.com/ling-stack-org/ling-plugin-chrome-browser/releases/tag/v0.1.2), and [Cua Driver v0.2.3](https://github.com/ling-stack-org/ling-plugin-cua-driver/releases/tag/v0.2.3). Office Documents v0.1.1 and v0.1.2 support reading workbooks on macOS. The v0.1.2 helper preserves the JSON type of numeric cell values. Ling Desktop verifies the catalog and runtime inventory of these releases with Ed25519.

### Desktop installation package comparison

Legacy 0.6.1 pair builds are all built from `14be1bdebd3d295a4f822981ae8cc18a32b9dd51`, using Electron 45.3.1. Each runner generates a resource list independently. Windows candidates are unsigned, macOS candidates are ad-hoc signed. None of the four development packages include an official Cua Driver provider. [0.6.1 compatible package](https://github.com/ling-stack-org/ling-stack/actions/runs/45187207804) · [0.6.1 thin package](https://github.com/ling-stack-org/ling-stack/actions/runs/45187216178)

| Platforms and products | Compatible packages (bytes) | Thin packages (bytes) | Reduce |
| --- | ---: | ---: | ---: |
| Windows x64 EXE | 788,970,364 | 743,359,378 | 45,610,986(5.781%) |
| Windows x64 unpacked regular file | 2,667,154,374 | 2,531,662,583 | 135,491,791 (5.080%) |
| macOS arm64 DMG | 794,378,186 | 793,969,911 | 408,275(0.051%) |
| macOS arm64 ZIP | 787,617,589 | 787,220,728 | 396,861(0.050%) |
| macOS arm64 unpacked regular file | 2,213,099,697 | 2,212,017,079 | 1,082,618 (0.049%) |

A file-by-file comparison shows that the independent plug-in resources moved by the thin package total 67,934,412 bytes in Windows and 874,891 bytes in macOS. The total difference also takes into account changes in files such as `app.asar`. The two modes complete GStack construction respectively, and the resource list summaries are different. Windows and macOS have 17 and 15 items respectively. The summaries of GStack files are different. The total number of bytes of the two sets of GStacks is the same.

### 0.6.2-alpha.1 homologous pairing construction

Both the compatible package and the thin package of commit `b258ac2215f1f3ca59dd670563b11f7451af0e7e` are built through GitHub Actions dual platform. The thin package removes the build and distribution materials for the Office Documents helper, Chrome Native Host, and extension ZIP. Windows Setup dropped from 789,295,466 bytes to 742,869,440 bytes, a decrease of 46,426,026 bytes (5.882%). The macOS DMG dropped from 794,938,380 bytes to 794,464,137 bytes, a reduction of 474,243 bytes (0.060%). macOS ZIP dropped from 788,124,669 bytes to 787,640,821 bytes, a decrease of 483,848 bytes (0.061%).

The unpacked Windows regular file dropped from 2,669,022,013 bytes to 2,528,504,971 bytes, a reduction of 140,517,042 bytes (5.265%). macOS regular files dropped from 2,214,969,183 bytes to 2,213,790,273 bytes, a reduction of 1,178,910 bytes (0.053%). Distribution material dropped from 68,020,557 bytes to 63,107,540 bytes on Windows and from 46,004,066 bytes to 45,915,927 bytes on macOS. Both modes boot via macOS arm64 DMG copy, Windows x64 installation, same version overlay installation and uninstallation. Thin package build does not switch the default packaging. [0.6.2 Paired Build](https://github.com/ling-stack-org/ling-stack/actions/runs/45851832576) · [0.6.2 Thin Package](https://github.com/ling-stack-org/ling-stack/actions/runs/45851628780)

A complete asset summary, distribution file count, and installation receipt for both modes can be found in [Pair Build Evidence](../../release/evidence/desktop-on-demand-paired-build-20261127.json). This comparison used the compatibility profile as the release default and covered package installation and startup.

All four groups passed resource authentication, connected to Desktop's own daemon, loaded the main window, and exited normally under an isolated configuration. Both Windows profiles passed installation, same-version replacement, and uninstall. Both macOS profiles started after copying the app from a verified DMG. Resource authentication took 78.603 and 114.198 seconds on Windows and 84.168 and 141.566 seconds on macOS for the compatibility and on-demand profiles, respectively.

A full launch of earlier macOS runners times out during the resource preparation phase. The daemon-only probe of the same batch of DMG recorded the resource authentication time of compatible packages and thin packages, which were 115.672 and 136.420 seconds respectively, both exceeding the original upper limit of 60 seconds. Current macOS and Windows installations reserve 180 seconds for resource authentication, and have an independent 20-second service readiness time limit after receiving the authentication receipt. [Measurement operation](https://github.com/ling-stack-org/ling-stack/actions/runs/45177615505)

Thin package plugin index fix The macOS arm64 and Windows x64 development packages for commit `b60f0c396` both start with archive verification and installation. Windows also overwrites installation and uninstallation with the same version. [Candidate Build Recheck](https://github.com/ling-stack-org/ling-stack/actions/runs/45293564788/attempts/2)

The 0.6.1 thin package of commit `fb48a9142201cd991a5e7a5e1848088199ca8aea` is launched with archive reconciliation and quarantine. macOS arm64 copies the application from DMG and then connects to its own daemon, loads the main window and exits normally. Windows x64 simultaneously via install, same-version upgrade, and uninstall. The candidate's DMG is 794,456,589 bytes and the EXE is 743,606,765 bytes. [0.6.1 Development Candidate](https://github.com/ling-stack-org/ling-stack/actions/runs/45677797080)

### Desktop development pre-release

GitHub Actions built the `v0.6.2-alpha.1` thin packages from `cf8f0b183349f5a34e66bafade0e0a6f37d56767`. The macOS arm64 DMG was 794,517,399 bytes, the ZIP was 787,671,659 bytes, and the Windows x64 Setup was 743,682,530 bytes. [Dual-platform build evidence](https://github.com/ling-stack-org/ling-stack/actions/runs/45796383293)

The macOS run verified startup from an ad-hoc signed app copied from the DMG, connection to the native daemon, and normal exit. The unsigned Windows Setup passed installation, startup, same-version replacement, and uninstall. Both runs verified first download and cache reuse of the GStack browser component included in that release.

#### v0.1.0 paired development builds

GitHub Actions built both profiles from `2876824e245588d278f8f2c4305494d1dd118b2c`
on macOS arm64 and Windows x64. GStack and the Cua Driver provider payload are
absent in both profiles. The on-demand profile also omits the Office Documents
Excel helper, Chrome Native Host, and Chrome extension archive.
[Compatibility build](https://github.com/ling-stack-org/ling-stack/actions/runs/46350968759) · [On-demand build](https://github.com/ling-stack-org/ling-stack/actions/runs/46350342513)

| Asset or payload | Compatibility (bytes) | On-demand (bytes) | Reduction |
| --- | ---: | ---: | ---: |
| macOS arm64 DMG | 239,594,182 | 239,205,092 | 389,090 (0.16%) |
| macOS arm64 ZIP | 234,383,894 | 233,961,083 | 422,811 (0.18%) |
| macOS arm64 installed payload | 698,358,052 | 697,179,142 | 1,178,910 (0.17%) |
| Windows x64 Setup | 261,074,175 | 214,628,865 | 46,445,310 (17.79%) |
| Windows x64 installed payload | 970,188,215 | 829,671,173 | 140,517,042 (14.48%) |

Both macOS profiles launched from a verified DMG copy, connected to their
Desktop-managed daemon, and exited normally. Both Windows profiles passed
installation, launch, same-version replacement, and uninstall. The public trial
ships the on-demand archives and SHA-256 checksums for manual download.
[Desktop v0.1.0 pre-release](https://github.com/ling-stack-org/ling-stack/releases/tag/v0.1.0)

#### Installed catalog acceptance

The macOS arm64 installation used the signed catalog for all three plugins.
The Excel helper read a workbook on both the updated and rolled-back Office
versions, and Chrome reconnected through Native Messaging with both Chrome
packages. Cua Driver reached a ready lease using the catalog cache. The two macOS
Cua packages contain the same executable bytes.
[macOS candidate build](https://github.com/ling-stack-org/ling-stack/actions/runs/47809131699)

The Windows x64 installation passed first download, update, offline rollback,
and restart for all three plugins. Chrome connected through the verified Native
Host, and Cua Driver passed the live window capture and target switch checks.
The Office helper started and returned `office_missing` on the GitHub-hosted
runner.
[Windows installed acceptance](https://github.com/ling-stack-org/ling-stack/actions/runs/48595335607/job/149327148444)

### macOS already has configuration switching

macOS arm64 uses the same isolated user directory, switching from the compatible development package of `14be1bdeb` to the thin package of `b60f0c396`. Both times, Desktop's own daemon was connected, the main window was loaded, and it exited normally. Before and after the switch, the primary workspace keeps Office and Chrome enabled, and the secondary workspace keeps Office disabled. MCP binding, workspace write approval, and existing plug-in start and stop events also passed the before and after switch control. The thin package uses a build-preserved diagnostic DMG, and the ad-hoc signatures of images and applications are verified natively. [Repair and Verification Records](https://github.com/ling-stack-org/ling-stack/pull/808)

Another isolation configuration has been started four times and switched three times in the order of compatible package → thin package → compatible package → thin package. All four times, I connected to Desktop's own daemon, loaded the main window, and exited normally. On the last two starts, both generations of gstack resources have been retained. The primary workspace has Office and Chrome enabled, and the secondary workspace has Office disabled. The startup and shutdown status, MCP binding, write approval, and existing plug-in event IDs after three switches are all consistent with the status after the first startup. [Evidence of resource migration between two generations](../../release/evidence/macos-plugin-profile-two-generations-20261124.json)

This retest uses ad-hoc signed development packages. When the two generations of gstack resources have filled up the cache, Desktop will retain the two generations of verified runtimes and delay the snapshot release of the third generation of gstack. Existing skill bindings can still be restored, and other cache exceptions will still prevent startup. The daemon regression for this path covers third-generation deferral and two-generation binding recovery. The officially signed version still needs to cover this situation.

macOS arm64 launches the `14be1bdeb` compatible package, the `b60f0c396` thin package, and the `1e015ff2` thin package in sequence using the same isolation configuration. All three applications are copied and installed from the verified DMG. After two generations of GStack fill up the cache, the third application connects to its own daemon, loads the main window, and exits normally. The 114 skill snapshots in each of the two workspaces are compared item by item, and plug-in start and stop, approval, audit events, and MCP binding are all retained. The third generation GStack snapshot release is delayed. [Third Generation DMG Build](https://github.com/ling-stack-org/ling-stack/actions/runs/45705368169)

`v0.6.2-alpha.1` DMG passed cross-version migration. Create two isolated workspaces with the 0.6.1 compatibility package of `14be1bde`, and then switch to the 0.6.1 thin package and pre-release thin package of `b60f0c39`. All three times, the application was installed from a verified DMG. The application passed ad-hoc signature verification, connected to Desktop's own daemon, loaded the main window, and exited normally. The pre-release version retains plug-in start and stop, workspace write approval, audit events, MCP binding, and 114 skill snapshots in each of the two workspaces. Two generations of GStack continue to exist, and the release of the third generation has been delayed. [Pre-release migration evidence](../../release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json)

### Windows already has a configuration switch

The Windows x64 `v0.1.0` compatibility and on-demand installers from commit
`2876824e245588d278f8f2c4305494d1dd118b2c` passed replacement in the same profile.
Both installed payloads matched their verified archives. The primary workspace
retained its Office and Chrome plugin settings, write policy, MCP bindings, and
plugin event identities. The secondary workspace retained its own Office setting
and write policy. The runner uninstalled the final package successfully.
[v0.1.0 profile migration evidence](https://github.com/ling-stack-org/ling-stack/actions/runs/48592319470)

Windows x64 first installs the 0.6.1 compatibility package of `14be1bdeb` on the isolated runner to a custom path, and then uses the 0.6.1 thin package of `b60f0c396` to overwrite the installation along the registration path. The files after both installations match the complete verification list of the corresponding candidate package. Both versions of Desktop connect to their respective started daemons, load the main window, and exit normally.

After overwriting the installation, Office and Chrome are still enabled in the primary workspace, and Office is still disabled in the secondary workspace. MCP binding, write approval of the two workspaces, and existing plug-in start and stop events are all the same as before the switch. Uninstalling cleans up the test installation directory. [Windows Migration Verification](https://github.com/ling-stack-org/ling-stack/actions/runs/45317805635)

Windows x64 installed the `14be1bdeb` compatibility package, the `b60f0c396` thin package, and the `97ec6701` thin package in sequence with the same isolation configuration. When started for the third time, two generations of GStack have filled up the cache. Desktop connects to its own daemon, loads the main window and exits normally. The published and archived skill snapshots and plug-in configurations of the two workspaces are compared before and after. The release of the third-generation snapshot was delayed, and the final uninstallation cleaned up the installation directory. [Three generations of installation re-inspection](https://github.com/ling-stack-org/ling-stack/actions/runs/45671212385)

The same three-stage process uses the public `v0.6.2-alpha.1` Setup as the third installation package. The 0.6.1 compatibility package is installed in a custom path, and the two upgrades are covered along the registration path. The three installed files all match their respective package verification lists, and Desktop all connects to its own daemon, loads the main window, and exits normally. The pre-release version retains plug-in start and stop, workspace write approval, audit events, MCP binding and skill snapshots of two generations of GStack. Uninstallation cleans up the test installation directory. [Windows pre-release migration verification](https://github.com/ling-stack-org/ling-stack/actions/runs/45845999418) · [Two-platform migration evidence](../../release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json)

## Thin package comparison and switching

1. Build thin packages that are compatible with the baseline and `LING_PLUGIN_EXTERNAL_ONLY=1` respectively, on the same independently reviewed source code commits and toolchains. Pre-publishing checks still need to be done through the platform's original Desktop.
2. Build the thin acceptance package with `catalog_managed_cua=true`. Confirm that the package report records `cuaDriverProviderSource: official-cache` and that the build uses the open-source catalog runtime policy. [Desktop candidate workflow](../../release/github-actions.md#each-release)
3. Verify offline boot and existing configuration migration on installed macOS arm64 and Windows x64 packages. Download Office, Chrome, and Cua Driver from the official catalog. After restarting Desktop, verify the native Excel helper, Chrome Native Messaging, and the Cua Driver lease. Exercise a workbook where Excel is installed. The hosted Windows runner checks helper startup and the `office_missing` response.
4. Each plugin verifies updates with a second signed version, and after a reboot checks the actual running version. Disconnect the network, roll back and restart, and recheck the actual call and workspace configuration of the previous version. Logs directory commits, platform signatures, version and SHA-256 of actual running files, first download size, DMG and EXE bytes. Desktop package reports provide `pluginMode` and `installedPayloadBytes`.
5. Build release candidates with the on-demand profile. The compatibility profile can reproduce the bundled baseline for a same-source comparison. [Desktop release workflow](../../release/github-actions.md)
