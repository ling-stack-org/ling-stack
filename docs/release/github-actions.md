# GitHub Actions Desktop Candidate Builds

The candidate workflow is [Desktop candidate](../../.github/workflows/desktop-prerelease.yml);
the entry point for an official tag is [Desktop release candidate](../../.github/workflows/desktop-release.yml).
The tag entry point takes one complete source SHA and builds on native macOS arm64 and Windows
x64 runners. By default it produces **Actions artifacts** only. A manual `create_draft=true`
selection or a new `v<major>.<minor>.<patch>` tag creates one **Draft release** after both
platforms succeed. The on-demand package is the default for workflow dispatch and release
tags. The open-source macOS build uses ad-hoc signing, and the Windows build uses the unsigned
development profile.

## First-time setup

1. Merge the workflow and the platform-specific build adaptations, and keep repository Actions enabled.
2. Use GitHub-hosted `macos-26` and `windows-2025` runners; no local runner is required. The
   workflow installs pinned build tools and resolves dependencies from the lockfile.
3. Do not add a PAT, signing certificate, or model API key. Build jobs have only `contents: read`;
   only the aggregation job that is manually asked to create a Draft uses the built-in
   `GITHUB_TOKEN` with `contents: write`.
4. Run `inspect` first and download the two `desktop-evidence-*` artifacts. A successful
   `inspect` means that diagnostic reports were collected; **it does not mean that native
   approval, distribution materials, or package acceptance passed**.
5. Resolve the reported issues and independently review platform inputs. The Mac compiler, SDK,
   headers, source closure, and Electron/OS fingerprints must match the static review record;
   the workflow never approves them automatically because tests passed.

The Desktop workflow is built independently of gstack. Archive verification confirms that
`gstack`, `gstack-browser`, and the old embedded identities are excluded, and install/startup
acceptance uses a fresh user directory. Users can connect a prepared gstack through
“Project → Plugin management → Skill packs”. Chrome for Testing and TestSavant models used by
the independent runtime are downloaded and verified on demand by the relevant capability, with
verification recorded with the skill package. A candidate enters aggregation only after native
review, actual bundled resources, and distribution materials pass. See the
[gstack usage guide](../design/agents/gstack-optional-plugin.md#prepare-gstack-runtime-from-source).

## Each release

Run the workflow, create a Draft, and publish an approved version in
`ling-stack-org/ling-stack`. Desktop update checks query that repository. Before triggering a
workflow, verify the target repository, source SHA, and tag, and preserve the original commit
pointed to by every published tag.

1. In the release PR, set the root `VERSION`, root `package.json`, Desktop `package.json`, and
   [shared product version](../../packages/contracts/src/product-version.ts) to the same SemVer
   product version. Merge only after review and tests pass.
2. Select the reviewed full 40-character commit SHA and name the new tag `v<version>`. Do not use
   a moving branch as the source, and do not reuse an existing tag or Release.
3. In `ling-stack-org/ling-stack`, open **Actions → Desktop candidate → Run workflow** and use:

   | Input | Value |
   | --- | --- |
   | Workflow ref | `main` |
   | `operation` | Run `inspect` first; after blockers are resolved, run `build` |
   | `source_sha` | Full source SHA already merged into `main` |
   | `release_tag` | `v<version>` matching the product version |
   | `plugin_mode` | `on-demand` by default. Select `bundled` for a compatibility comparison |
   | `catalog_managed_cua` | Enabled by default with `on-demand` to load the verified official Cua Driver |
   | `windows_catalog_smoke` | Enabled by default with `on-demand` to check the installed plugin lifecycle and Cua Driver capture |
   | `create_draft` | `false` to retain candidate artifacts only; `true` to create a Draft after both platforms succeed |

   For package size comparisons, use `on-demand` with `create_draft=false`, then build a
   compatibility package from the same source SHA and record the comparison data in
   [Independent plugin packaging and distribution](../design/integrations/plugin-independent-packaging.md#thin-package-comparison-and-switching).
   `on-demand` skips the Excel helper, Chrome Native Host, and extension ZIP builds, so the
   Windows thin package does not require the .NET SDK for the Excel helper. The distribution
   manifest collects the native sources and licenses actually bundled for the selected mode,
   and archive verification checks that mode.

   The on-demand installer embeds
   the provider trust policy and reports `cuaDriverProviderSource: official-cache`
   and `cuaDriverProviderSigningTier: unsigned_dev`.
   Install the provider from the Ling Ed25519 catalog, restart Desktop and verify
   the provider operation. The macOS provider uses ad-hoc signing and the Windows
   provider has no Authenticode signature. No platform certificate variables are
   required for this candidate.
   A Windows on-demand Draft requires passing installed plugin lifecycle and Cua Driver
   capture evidence from the native runner.
   The lifecycle check uses the current and rollback catalog versions recorded in
   [the reviewed plugin pins](../../scripts/release/windows-installed-plugin-lifecycle-pins.json).

4. Download and inspect the generated installer, per-platform verification JSON, distribution
   archive, and `checksums.txt`. Mac produces an arm64 DMG/ZIP; Windows produces an x64 Setup
   EXE. There are no Intel Mac, Windows ARM64, or automatic-updater artifacts.
5. On a test account and test machine, perform installation, startup, real model tasks, exit and
   restart, uninstall, and any Office, browser, or Computer Use acceptance relevant to the
   version. Record what was not covered. The workflow checks silent installation, same-version
   overwrite upgrade, complete file comparison, and uninstall cleanup on a temporary Windows
   runner. After first install, start the actual application with an empty user configuration
   and verify resource authentication, the Desktop-launched daemon connection, main-window load,
   and normal exit. Windows installation evidence records startup and resource-preparation time.
   Validate interactive UI, model, and plugin behavior on the test machine using the
   [development candidate checklist](development-packages.md). On macOS, copy the verified DMG
   to a temporary real path, use an isolated user configuration to verify resource preparation
   (resource authentication may wait up to 180 seconds), the Desktop-owned daemon, main-window
   load, and normal exit, and save `macos-installed-startup.json` in the evidence artifact.
   Skill-pack installation, browser downloads, and page interaction are separate connected-runtime
   acceptance steps.
6. The maintainer reviews the Draft and native acceptance evidence and decides whether to
   publish manually. Open-source prereleases use the ad-hoc macOS and unsigned Windows
   packages. Record their platform signature status in English release notes. Preserve the
   published tags and assets. GitHub's `/repos/ling-stack-org/ling-stack/releases/latest`
   endpoint selects qualifying releases published with `draft=false` and `prerelease=false`.

## Development prereleases

When the maintainer authorizes a public trial, choose a new SemVer prerelease such as
`v0.6.2-alpha.1` and build it from a reviewed `main` commit. Run Desktop candidate with
`create_draft=false` for the default on-demand package. Download the two
candidate artifacts from the same run, then use `scripts/release/desktop-release.mjs assemble`
to verify and assemble the assets. After checking the archive, install/startup evidence,
distribution materials, and checksums, publish both platform packages in the same GitHub
Pre-release. Record the source commit, signing status, actual acceptance, and platform limits
in the release notes. Desktop's production update check uses GitHub Latest.

Trigger a dual-platform build with the reviewed SHA and version substituted for the placeholders:

```bash
gh workflow run desktop-prerelease.yml --repo ling-stack-org/ling-stack --ref main \
  -f operation=build \
  -f source_sha=REPLACE_WITH_REVIEWED_FULL_COMMIT_SHA \
  -f release_tag=REPLACE_WITH_APPROVED_RELEASE_TAG \
  -F create_draft=false
```

Download the macOS arm64 or Windows x64 thin package and its SHA-256 file from
[Desktop v0.1.0](https://github.com/ling-stack-org/ling-stack/releases/tag/v0.1.0).

For the build source, measured scope, and size records, see [Independent plugin packaging and
distribution](../design/integrations/plugin-independent-packaging.md#desktop-development-pre-release).

## Cloud verification before merge

For a same-repository PR, maintainers may add the `desktop-package-inspect` label to collect
real dual-platform diagnostics. The `desktop-package-build` label runs a complete dual-platform
candidate build; neither label creates a Release. Labels from external forks do not trigger this
flow. After a new commit, add the relevant label again to inspect the new SHA. This verifies
build adaptations before merge; it does not replace main-branch CI or independent source review.

## Failure and recovery

- If either platform fails, do not create a single-platform Release; retain the available diagnostics for investigation.
- If a Mac runner image or source change invalidates review fingerprints, collect fresh observation evidence and complete an independent review; do not refresh the approval record automatically.
- Notices and the SBOM must come from the current version and this run's resource production. Materials from an older Release are not source evidence for current dependencies.
- If upload or summary verification fails after Draft creation, the unpublished Draft remains and the job fails. Inspect that Draft and retry with a new version/tag; the scripts do not delete or overwrite leftover assets automatically.
- All normal distribution still must satisfy the [third-party notice boundary](../../THIRD_PARTY_NOTICES.md#binary-distribution-boundary). Certificate-free development candidates and formally signed/notarized acceptance are recorded separately.
