# Windows development package and real-machine test record (2026-10-09)

The Windows x64 development installer was built and the installed application was checked in an
isolated test environment through model dialogue, file read/write, session persistence, system
restart, and uninstall. The package version is `0.1.2-alpha.1` and it is unsigned. Full GUI,
Office interoperability, and Computer Use acceptance remain pending.

## Download and fixed source

Distribution-material record (2026-10-10): this page preserves the identity and acceptance
evidence for the original test package, whose original Release was converted to Draft. For the
current license instructions and SBOM package, see the [Windows distribution-material record](../windows-distribution-20261010/README.md).
The legacy package links below are for internal evidence tracing only; they are not a subsequent
public download entry point. Measurements on this page do not mean that a new installer has been
accepted again.

- [Development prerelease page](https://github.com/ling-stack-org/ling-stack/releases/tag/windows-dev-0.1.2-alpha.1-20261009-f0a632b)
- [Windows x64 installer](https://github.com/ling-stack-org/ling-stack/releases/download/windows-dev-0.1.2-alpha.1-20261009-f0a632b/Ling-Stack-0.1.2-alpha.1-windows-x64-f0a632b-setup.exe)
- [Matching fixed source](https://github.com/ling-stack-org/ling-stack/releases/download/windows-dev-0.1.2-alpha.1-20261009-f0a632b/ling-stack-source-f0a632b.zip)
- [Redacted evidence package](https://github.com/ling-stack-org/ling-stack/releases/download/windows-dev-0.1.2-alpha.1-20261009-f0a632b/windows-dev-evidence-20261009.zip)
- [SHA-256 checksums](https://github.com/ling-stack-org/ling-stack/releases/download/windows-dev-0.1.2-alpha.1-20261009-f0a632b/SHA256SUMS.txt)

The installer corresponds to fixed source **f0a632b1bd5bd09b12778cbd7da3d26c354b832f**;
the base commit is `b529a4b475f41442b29b59ff5bfeeece8879c74e`. The development prerelease tag
points to the packaging commit. PR reports, later merges, or squash commits are not build inputs
for this installer.

| Artifact | Size (bytes) | SHA-256 |
| --- | ---: | --- |
| Ling-Stack-0.1.2-alpha.1-windows-x64-f0a632b-setup.exe | 246639272 | 2BB170CE7BD16032CBBA5CBE56EE655FCDAED46C80F9DE94F1231BA7A19C50A9 |
| ling-stack-source-f0a632b.zip | 42867630 | E7A1C009D5164C30FA0E0040F6DD5867AE9DE4E793EB63D46BD112A35BC70F54 |

Installed main-program SHA-256: `BD0AED10D7ECBE4643D4974456EDDBC41330F8BA9365AD9FEB0E30CFF016FA66`.

## Two source fixes

1. **Windows Office Driver:** Receive the Excel COM object as `object` in `Execute`, then bind it
   to the statically typed mutation method for distribution to fix compilation. Subsequent COM
   processing remains unchanged; Office runtime interoperability was not accepted in this round.
2. **Daemon CLI:** Call the macOS restricted-command bootstrap only on Darwin to fix the restricted
   startup rejection after Windows installation (`_command_packaged_platform_invalid`). Windows
   still rejects direct calls to that macOS discovery function; native-component platform checks
   were not relaxed.

## Actual measurements

All tests used the installer SHA-256 recorded above. Model tasks ran through the installed
application's background API. Window-load logs and process checks are not graphical-interface acceptance.

| Verification item | Result | Scope |
| --- | --- | --- |
| Complete Windows packaging | PASS | `desktop package:win` exited 0 and generated an x64 NSIS installer |
| Install and start | PASS | Silent install, current-user file/registration checks, background health, and window-load record |
| Local model dialogue | PASS | Qwen3 1.7B; `17 + 25 = 42` |
| Built-in startup and exit | PASS | Headless smoke ran twice; the port was released after normal exit |
| Relaunch with saved session | PASS | Original task was found after restart; force-stop was used for normal window cleanup |
| System restart | PASS | Original session and model settings were read; a new `19 + 23 = 42` task completed |
| Uninstall | PASS | Programs, uninstall registration, shortcuts, and Browser Host registration were cleaned up |
| Current-user model connection and dialogue | PASS | Existing gpt-6.1-sol/OpenAI Responses configuration reused; connection check passed; `17 + 25 = 42` |
| Current-user model file task | PASS | Read → write → read succeeded; one-time write approval; synthetic values total 95 yuan |
| Current model configuration and session persistence | PASS | Default models, credential presence, and completed conversation records verified |
| Common UI configuration, task submission, exit click, and screenshots | NOT_RUN | No graphical interaction or screenshot evidence |
| Office interoperability, Computer Use, lock screen, and multi-monitor/DPI | NOT_RUN | A successful build is not acceptance evidence for these features |

Lifecycle testing used independent user data, test projects, and local models. A later round
reinstalled and reused the current model as requested and completed Chinese dialogue and file tasks;
it did not exit/restart, restart the system, or uninstall again. The two rounds are preserved in
[lifecycle-test.json](lifecycle-test.json) and [current-model-test.json](current-model-test.json)
and must not replace one another.

The file-task output is summarized in [functional-test-results.md](functional-test-results.md).
Its original Chinese artifact is retained as `功能测试结果.md` for evidence fidelity; its SHA-256
is `3EB5A52C4B51A016E710DB8BCC949E7BC903B2C1DDB2973EA31CDE7C02BBF414`.

## Environment and constraints

The tested system was Windows 11 Professional Workstation Edition x64, `10.0.26200`. Build tools:
Git 2.55.0.windows.3, Node 22.22.1, pnpm 10.0.0, Rust/MSVC 1.97.1, VS Build Tools 17.14.36,
MSVC 14.44, Windows SDK 10.0.26100.0, and .NET SDK 8.0.424. The package contains Electron
44.5.1 / Node 24.21.0. See [tool-versions.json](tool-versions.json) for the detailed record.

The target is Windows 10/11 x64; only Windows 11 was tested. Windows 7/8/8.1 and 32-bit Windows
are unsupported, no ARM64 native package is provided, and simulated operation was not verified.

The development package uses `unsigned_dev + development` and does not enable the bundled Cua
Driver. Lack of an Authenticode publisher signature or SmartScreen interactive acceptance is not
evidence of an official release or complete product acceptance.

The local Qwen cold start once exceeded the connection-check timeout; the final passing result
assumes model weights were loaded first. Current-user diagnostics still include
`secrets_store_unavailable` because the system keychain was unavailable; the actual call completed
using locally saved model credentials.

Public records contain synthetic test data, results, versions, and hashes only. They contain no
model keys, internal addresses, complete model configurations, user databases, backups, session
scripts, or private machine paths. Large installers are delivered as prerelease attachments and
are not stored in Git history.

## Merge impact and verification

Compared with remote `main` at `b529a4b`, source changes were limited to a local-variable type in
the Office Driver and platform-entry conditions in the Daemon CLI. Dependency lockfiles, database
structures, configuration formats, server APIs, and release pipelines were unchanged. The macOS
portal retains its original call path; Windows and Linux skip the macOS-only discovery. Office
runtime interoperability and actual macOS operation still require their corresponding platform acceptance.

Packaging, Windows post-install startup, and task checks passed. Before the PR, the Windows
bootstrap-rejection check and `dotnet build --configuration Release --no-restore` were rerun and
passed. The native build had zero errors and one pre-existing CS8601 nullable-reference warning.
The merge-tree simulation against `main` showed no conflict; after opening a PR, use the latest
GitHub mergeability and CI results as the basis for merging.
