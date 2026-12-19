# Ling Desktop Windows Publishing Decision Record

Initial decision: 2026-07-17. Current source pin: 2026-12-02.

Status: The bundled standard-tier and three-level signing strategies are frozen. The production Publisher and release-owner sign-off is still pending.

Scope: The first bundled Windows x64 candidate for Desktop Computer Use PiP.

This record provides the decision evidence for implementation plan T15.5. It separates
engineering constraints that are already frozen (and must be implemented as specified)
from release choices that require confirmation by Product, Legal, or the release owner.
Unconfirmed choices must not be made ad hoc during Windows VM acceptance.

## Frozen engineering constraints

### Provider source and build lock

- The Windows candidate verifier accepts the exact `cua-driver-rs 0.9.1` reference identity.
- Fixed upstream tag: `cua-driver-rs-v0.9.1`.
- Fixed Windows x86_64 asset: `cua-driver-rs-0.9.1-windows-x86_64.zip`.
- Fixed asset size: `12,410,644 bytes`.
- Fixed asset SHA-256:
  `a66991e51fa66d987b40a13fb22d170cc45f86a97a4de4373e1d6c49df9bdd10`.
- Fixed unpacked `cua-driver.exe` SHA-256:
  `27cb92a5cb4c6131d47133eee65a0c9900851c455cd159800a4aaa965470242d`.
- Fixed unpacked `cua-driver-uia.exe` SHA-256:
  `235be65371082c22bf0b3fae703e1f250c817519e1d2b40a814f5ebe5b011151`.
- The zip and PE files above are upstream `0.9.1` reference evidence only; they do not enter the Ling package directly.
- The final packaged provider must be built from the fixed tag commit/tree, `Cargo.lock`,
  the `ling-managed-embedded-v1` patch series, and the locked MSVC/Windows SDK toolchain.
- The standard user package contains only the final `cua-driver.exe`. It uses a post-sign
  seal, while the Ling-signed catalog sits outside the payload and covers
  `payload/ling-cua-driver.exe` and `payload/provider-seal.json`. The covered seal then
  anchors the provider lock digest without making the catalog self-referential. The
  reference asset SHA or candidate manifest must never substitute for installed-runtime identity.
- `Ling Stack Setup.exe` is the only installer. It releases `cua-driver.exe` as a Ling-private
  resource under the versioned `resources/providers/.../payload/` directory. It does not
  register a second product, modify `PATH`, create Start-menu entries or Windows services,
  or provide a separate uninstaller/updater. A provider downloaded or signed only in a
  runner's temporary directory is not considered bundled.
- `cua-driver-uia.exe` is recorded only as a CI source-build audit artifact. It must not be
  signed, sealed, or included in the standard user package until the conditional-UIAccess
  slice is complete.
- The standard provider is launched from the Rust embedded entry point in a non-inheritable
  `KILL_ON_JOB_CLOSE` Job Object. Desktop terminates the main process only through the child
  handle it originally held; the production path must not call `taskkill /T` by numeric PID.
- Readiness must come from `ling/managed_readiness` for the current MCP child and be bound to
  its PID, memory nonce, generation, session, Medium integrity, and Job Object. One-shot
  diagnostics are for build, preflight, and acceptance only; they must not be projected as runtime readiness.
- A lock, disconnect, fast-user-switch, or input-desktop change must first revoke leases and
  tools. After unlock, readiness must be probed again with a new child/generation; old readiness
  must not be reused.
- The provider-signing order for `electron-builder@26.15.3` must be proven by a test-certificate
  spike: `afterPack` signs the PE and creates the seal and catalog, the custom signer skips the
  sealed provider, and `afterSign` plus final NSIS verify byte-for-byte identity. Any second
  signature or post-seal mutation fails.
- In addition to `supportedWindowsBuilds`, the release policy must list
  `requiredAcceptanceCells`. Every build must include at least a single-display cell and a
  dual-display mixed-DPI cell. Cells are append-only; after complete aggregation the matrix
  finalizer must still report `MANUAL_REVIEW_REQUIRED`.
- The Windows handoff contains a shared `handoff-index.json` and a manifest for each cell. Each
  report binds the same `handoffIndexSha256` and its own `cellManifestSha256`. Windows operators
  use `-HandoffManifest` as the single entry point for real-cell execution. The manifest is
  not the trust root; the protected workflow or a detached signature fixes the index digest.
- Daemon provider health and Windows VM smoke must both reject higher, unreviewed versions.

Provider upgrades require a separate PR. That PR must update the source/build lock, verifier,
accepted distribution tuple, VM smoke, CI, and this record, and must repeat source/license/SHA,
schema/tool, real-window lifecycle, upgrade, and rollback acceptance. It must never follow
GitHub `latest` automatically.

### Signing tiers and conclusion limits

`bundled_embedded`, the capability level (`standard` or `uiaccess`), and the signing tier are
independent dimensions. The first implementation targets `standard + test_signed_internal`;
it does not wait for a production certificate.

| `signingTier` | `distributionChannel` | Use | Maximum conclusion |
| --- | --- | --- | --- |
| `unsigned_dev` | `development` | Local or pre-signing engineering verification; no trusted catalog | Must not advance |
| `test_signed_internal` | `internal` | Automated Windows CI, isolated internal Windows QA, and final Setup acceptance | `INTERNAL_TEST_PASS`; `releaseReady=false` |
| `production_signed` | `production` | Official release candidate | `RELEASE_PASS` / `releaseReady=true` only after all production gates pass |

`test_signed_internal` must use real Authenticode signatures for the PE, catalog, Ling app,
uninstaller, and NSIS; a JSON `signed=true` field is not a substitute. An external harness
provisions the test root and private keys only on an ephemeral CI VM or a dedicated isolated QA
machine. `ephemeral-ci` material is deleted or rolled back after each job. `managed-internal`
may be managed continuously by an external PKI only on a dedicated isolated QA image/VM; it must
not be distributed with Setup/PFX, imported by Ling, or placed on ordinary development machines,
general golden images, or production trust chains.

The governed signing tuple is fixed to the NSIS installer, installed Ling main PE, trusted
uninstaller, private `cua-driver.exe`, and signed-tier `provider-integrity.cat`. The private
provider payload may contain no other executable. Electron/Chromium vendor DLLs and native
resources continue to follow the existing Electron Builder policy; this design does not silently
enable `signDlls`. The candidate records normalized path, hash, and observed-signer inventory;
adding a Ling-owned executable requires an explicit policy/schema extension first.

Tier and channel values in a candidate are facts to verify, not authority. An independent
verifier derives the lowest tier from the governed tuple's actual signature chain and channel
policy. Mixed or duplicate signatures, any unsigned governed member, a production test root,
an unexpected executable in the provider payload, or any invalid tier/channel combination must
fail closed. A development tuple must derive every expected governed PE as `unsigned_dev`, have
no catalog, and be enabled only by the compile-time development gate. The candidate also binds a
clean `preSignPayloadSha256` and final hashes for each tier. Production candidates must be
regenerated from a clean pre-sign payload; overwriting, appending signatures, or promoting a
test-signed PE directly is prohibited.

### Provider release risk

Upstream `cua-driver-rs-v0.9.1` was released on 2026-07-20 and is marked
`prerelease=true` on GitHub. The reviewed `cua-driver.exe` and `cua-driver-uia.exe` have no PE
certificate table, so they cannot be described as trusted by Authenticode or SmartScreen.

Therefore, `0.9.1` may enter only the `internal` acceptance channel. Ling does not re-sign the
reference assets. The bundled target's signing authority is `ling_approved_repackage`: Ling
builds `0.9.1 (Ling build 1)` from the fixed MIT source and signs its own final PE. The TryCua
tag, archive, and hash remain provenance evidence only; Ling test or production certificates
must not be attributed to TryCua. Public production release remains blocked until a stable
upstream version passes the same source-build/signing/acceptance matrix, or the responsible
owner records explicit acceptance of the prerelease source pin.

Production bundled-standard acceptance requires `Valid` Authenticode on the final main PE and
provider catalog, bound to the approved Ling signer subject, certificate SHA-256, and timestamp
policy. It must also prove that the catalog is complete and that the package contains no
UIAccess helper. Accepting the prerelease risk alone does not change `releaseReady` to `PASS`.

Internal test-signed acceptance may waive real engineering gates for Authenticode integrity,
catalog, Electron Builder hooks, tamper checks, install/upgrade/uninstall, MCP, and Job Object
behavior, but it cannot prove the production Publisher, SmartScreen reputation, or production
WDAC/App Control compatibility. `Status=Valid` describes Authenticode validity only in the
current trust context. SmartScreen evidence must bind the exact candidate, time, VM, MOTW,
network, and policy; it may record only bounded `observed_no_warning`, never “SmartScreen
certified” or “permanently trusted”. A WDAC compatibility claim must bind policy id, version,
hash, and enforcement mode.

### Ling installation scope

The first Ling Desktop Windows package is fixed to:

```text
oneClick = true
perMachine = false
requestedExecutionLevel = asInvoker
packElevateHelper = false
```

This is a per-user installation without administrator privileges under the current user's
LocalAppData. The first release does not offer a per-user/per-machine choice in one installer.
If enterprise all-users support is needed later, it requires a separate per-machine artifact,
certificate policy, and clean-machine acceptance path.

This installation scope declares `standard` integrity coverage only. Upstream
`cua-driver-uia.exe` would require Authenticode, ShellExecute, and a secure path such as
`Program Files` to obtain UIAccess. The current LocalAppData package does not meet those
conditions: runtime must not treat helper presence as readiness, and users must not be asked to
disable `EnableSecureUIAPaths`. The standard package excludes the helper; only a future
secure-path artifact may add it to the release tuple.

### Certificates and third-party boundaries

- Internal candidates use policy-pinned test certificates. An external harness configures the
  trust root temporarily and it does not enter the product; this certificate can produce only
  `INTERNAL_TEST_PASS`.
- Production candidates' app, uninstaller, NSIS, main provider PE, and provider catalog must be
  signed with an organizational identity approved by the legal issuing entity.
- The production path prohibits personal developer certificates, shared PFX files, and
  exportable long-lived private keys in ordinary CI secrets. Prefer Azure Trusted Signing or an
  organization-controlled cloud HSM/EV signing service.
- Ling builds and signs its own provider distribution from the fixed MIT source. The upstream PE
  remains unchanged and is used only for provenance comparison.
- The actual Authenticode identities for the main provider PE, provider catalog, Ling app,
  uninstaller, and NSIS must be fixed by the applicable internal/production policy.

### Rollback unit

Release and rollback are inseparable:

```text
(Ling Desktop version + exact provider version + provider lock SHA-256
 + signingTier + distributionChannel + observed certificate fingerprints
 + pre-sign payload SHA-256 + main PE seal SHA-256 + catalog SHA-256/null)
```

Keep the last accepted set of signed Ling installers and provider assets. If any signing,
health, PID/HWND identity, real-capture, installation, or upgrade gate fails, stop publishing
and roll back the entire tuple. Hot-swapping only the provider while retaining old evidence is
prohibited.

Test-signed and production-signed PE, catalog, app, and installer bytes differ. They therefore
require separate candidate manifests, hashes, and SmartScreen/WDAC evidence; internal candidate
release evidence must not be reused.

## Decisions pending from the release owner

1. **Whether the current prerelease source pin is acceptable for public release.** The
   recommendation is no; use it only for the `internal` channel. PE signing remains an
   independent hard gate and cannot be waived.
2. **Ling's legal production Publisher name and signing service.** Choose between Azure Trusted
   Signing and an organization-controlled cloud HSM/EV solution, then configure the CI identity
   and audit owner. This blocks only `production_signed` / `RELEASE_PASS`, not the test-signed
   bundled implementation.
3. **Windows support floor.** Electron 43.1.1 supplies only a “Windows 10 and later” framework
   boundary. Ling must choose the actual product range. The recommendation is to start with
   Windows 11 x64 and list exact versions in the real-VM build matrix; support for Windows 10 or
   multiple Windows 11 versions requires acceptance for each version.
4. **Whether the first release must support UIAccess-only elevated/UWP pixel input.** The
   recommendation is not to require it initially and to keep the standard tier. If required,
   add a secure-path/per-machine Computer Use helper artifact; placing the helper only in
   `extraResources` is insufficient.
5. **Whether enterprise all-users installation is required.** The recommendation is no for the
   initial release. If it is required, the current per-user candidate cannot be reused; create a
   separate per-machine plan.

Production full acceptance remains `BLOCKED` until items 2 and 3 are confirmed. The release
must provide the expected Ling/provider signer subject, certificate SHA-256, the owner-approved
Windows build allowlist, complete `requiredAcceptanceCells`, and the reviewer and candidate-build
attestor identity, key id, and canonical SPKI SHA-256 for manual evidence. The identities,
key ids, and SPKIs of those two roles must be mutually exclusive. A `Status=Valid` certificate
or an operating-system version string alone is not enough to close the gate.

The owner's approval must be written to a policy file conforming to
`docs/release/evidence/windows-release-policy.schema.json`. The candidate manifest binds the
policy SHA-256; the runner must reject signer subjects, certificate fingerprints, Windows builds,
or reviewer keys supplied ad hoc on the command line. The six types of manual acceptance evidence
must each use an independent kind, candidate/host/session/build binding, a reviewer-routing claim
different from the operator, and a report-relative attachment hash. A JSON claim, empty file, or
PASS switch is not identity trust. Final promotion requires an independent verifier to validate
policy-pinned reviewer and candidate-build detached signatures.

Code, schema, runner, and handoff work may be completed and merged before production sign-off.
Windows operators may use the test-signed Setup to complete real-machine functional acceptance
and report `promotionStatus="INTERNAL_TEST_PASS"`; it remains `releaseReady=false`. Until
production inputs and evidence are closed, the lifecycle may be recorded only as “waiting for
production release inputs”; it must not invent a new `promotionStatus` or mark Windows support
release-ready. Only external validation of a production candidate yielding `RELEASE_PASS` permits publication.
