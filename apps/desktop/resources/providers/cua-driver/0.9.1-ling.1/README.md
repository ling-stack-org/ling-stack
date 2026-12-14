# Cua Driver source-build inputs

This directory locks the source inputs for `0.9.1 (Ling build 1)`. It contains
no provider executable and is therefore not a shipped provider artifact.

`provider-lock.json` enables Darwin arm64 and pins the pre-sign SHA-256 from
repeated native builds. The product packager checks that platform record and
requires a source-built binary with the matching digest. Windows x64 still
needs native build evidence for the main provider and its audit-only UIAccess helper.

The builder takes the upstream tag, commit, tree and license digest from the
provider lock. `source-build-inputs.json` pins the Cargo lock, patch series,
reference archives and native toolchains. Its `packagingGate.eligible=false`
keeps source-build attestations from authorizing a package on their own.

The five committed patches route managed state, expose content-free live
readiness, own host/stdio/Job Object lifetime, return structured standard-tier
capability errors and add a one-way provider input-fence control thread.
Package signing, installation and runtime acceptance use the final Desktop artifact.

On macOS, launch the managed provider with its private, absolute
`CUA_DRIVER_STATE_HOME` as the working directory. The default socket stays at
`run/cua-driver.sock` under that root. For paths of 104 UTF-8 bytes or more,
the listener, request client and control connection use the relative address
after comparing the working directory's device and inode with the state root.
A mismatched directory, symlink or regular file at the socket path prevents
startup. State validation and cleanup use the absolute path.

The locked upstream commit is not globally clean under Rust 1.97.1 `cargo fmt`
(unrelated untouched files produce a large baseline diff). The build therefore
runs locked `rustfmt --check` over the eight newly introduced Rust files listed
in `series.json`, and separately compiles/tests every selected Cargo package.
Modified upstream files remain bounded by exact patch/touched-path digests rather
than being rewritten solely to erase unrelated baseline formatting drift.

## Reproduce the candidate

Run in the separately governed private native release environment for the target platform:

```bash
node apps/desktop/scripts/build-cua-driver-provider.mjs \
  --platform darwin \
  --work-dir "$RUNNER_TEMP/ling-cua-driver/a" \
  --output-dir "$RUNNER_TEMP/ling-cua-driver/a/output"
node apps/desktop/scripts/verify-cua-driver-source-build.mjs \
  --attestation "$RUNNER_TEMP/ling-cua-driver/a/output/source-build-attestation.json" \
  --output-root "$RUNNER_TEMP/ling-cua-driver/a/output"
```

`--work-dir`, its `source`/`cargo-target` children, and `--output-dir` are
explicitly owned build paths. Source, target, and output paths must be fresh;
the builder never recursively deletes or initializes over an existing path.

On macOS, the locked final-link contract accepts only the reviewed thin-binary runtime
identity. The builder allows up to 32 final-link attempts on arm64. On retry it
updates the modification time of the binary's Rust entry point and reuses the normalized
dependency archives. A mismatch is discarded before UUID rewrite or codesign, and exhausting the
bound fails the build. This is a fail-closed selector, not a relaxation of the mandatory
independent A/B byte comparison.

The output contains the pre-sign binary, SPDX SBOM, regenerated third-party
notices, `source-build-manifest.json` and
`source-build-promotion-inputs.json`. It never contains the upstream release
archive, a `.git` directory, `cua-driver-uia.exe` in the packaged payload, or a
fabricated provider seal. A second same-platform output must pass
`--compare-a/--compare-b` before a later signing/promotion slice may update the
V2 platform lock.

After both native candidates pass independently, upload the A/B output. A dependent job on
the same operating system downloads that artifact into a fresh root and generates the
review-only proposal:

```bash
node apps/desktop/scripts/promote-cua-driver-source-build.mjs \
  --platform darwin \
  --candidate-a "$RUNNER_TEMP/ling-cua-driver-download/a/output" \
  --candidate-b "$RUNNER_TEMP/ling-cua-driver-download/b/output" \
  --output-dir "$RUNNER_TEMP/ling-cua-driver-download/promotion"
```

The fresh output contains only a proposed `provider-lock.json` and
`source-build-promotion-receipt.json`. The receipt is always
`MANUAL_REVIEW_REQUIRED`: the upload/download round trip proves the serialized artifact is
what the fixed verifier consumed, but it cannot prove independent A/B build-runner
provenance, commit the lock, mutate this non-promoting source-input file, copy provider
binaries, or claim final signing identity. After the proposal and independent lock anchor
are reviewed and committed, native candidates must be rebuilt again so their attestations
bind the new committed lock before package staging.

The CLI captures the canonical output-parent native identity before either candidate is
executed. It later requires that same identity under the native parent lease, writes a
private identity-checked sibling, and publishes with no replacement. Parent symlink,
junction, reparse or directory swaps fail closed and cannot redirect proposal bytes.
