# Ling Stack Documentation

Status: current documentation portal
Owner: repository maintainers
Last verified: 2026-11-29
Document type: governance index
Code and test anchors: the linked owner documents and `corepack pnpm check:docs`

This page is the starting point for the documentation tree. It points to maintained
contracts and guides, the current delivery index, release boundaries, and historical
records without flattening every design file into one list.

## Start Here

- [Repository overview](../README.md) covers the product, source setup, data boundaries,
 and contribution entry points.
- [Getting Started](getting-started.md) walks through a local daemon, Web UI, model, and
 first conversation.
- [Architecture](architecture.md) explains the current package and runtime shape.
- [Daemon API](daemon-api.md) describes the loopback API and health endpoints.
- [Troubleshooting](troubleshooting.md) collects setup and development recovery steps.
- [Contributing](../CONTRIBUTING.md) defines development, documentation, testing, and
 review expectations.

## Product And Architecture

- [Design Documentation](design/README.md) is the maintained index of product contracts,
 architecture decisions, safety boundaries, and protected implementation plans.
- [Implementation Status](design/governance/implementation-status.md) is the cross-feature index of
 active delivery, platform closure, pending decisions, and tracked follow-ups.
- [Product Design](product-design.md) describes the product-level experience and scope.
- [UI 2.0 Documentation](design/clients/ui/README.md) is the entry point for the shared
 Web/Desktop interface contract and acceptance rules.
- [Provider Adapters](provider-adapters.md) and [Pi Integration](pi-coding-agent-integration.md)
 cover model and runtime integration boundaries.
- [Architecture Decision Records](adr/README.md) records decisions that apply across
 packages or extensions.

Use the design index for a capability contract. Use Implementation Status for whether
material work or a platform gate remains. The linked owner document defines behavior and
acceptance details.

## Guides, Release, And Testing

- [Community project review](community/first-project-review.md) is a small discussion-only
 trial for a model configuration.
- [Community launch kit](community/launch-kit.md) collects introduction drafts and first-user
 feedback material.
- [Release Policy](release/README.md) defines release classes, versioning, and publication
 boundaries.
- [Desktop Release And Acceptance](release/desktop.md) covers packaging and platform gates.
- [Development Packages](release/development-packages.md) lists platform setup and build
 commands for desktop packages.
- [Release Evidence](release/evidence/README.md) explains the retention boundary for signed
 and packaged evidence.
- [CI Maintenance](maintenance/ci.md) documents hosted checks, scheduled validation, and
 rerun policy.
- [External Work Live Smoke](external-work-live-smoke.md) and [Seedream Live Smoke](seedream-live-smoke.md)
 describe their named integration checks and limits.

Source builds, focused tests, and local evidence do not by themselves establish packaged
client or release readiness. Follow the owner contract and release gate for the claim you
need to make.

## Maintenance And Governance

- [Documentation Records](maintenance/documentation-records.md) indexes date-bearing
 checkpoints, reviews, audits, acceptance records, and evidence notes.
- [Development Handoffs](maintenance/development-handoffs.md) retains bounded transition
 material while native, recovery, or implementation gates remain open.
- [Documentation Cleanup Record](maintenance/document-cleanup-inventory.md) records the
 October 2026 cleanup and its retained classification. It is a historical record.
- [Asset Provenance](maintenance/asset-provenance.md) tracks source and redistribution
 information for repository assets.
- [Open-Source Readiness](maintenance/open-source-readiness.md) records publication
 preparation and deferred online settings.
- [Security Policy](../SECURITY.md), [Support](../SUPPORT.md), and [Third-Party Notices](../THIRD_PARTY_NOTICES.md)
 cover reports, usage questions, and licensing notices.

## Historical Records

Date-bearing documents preserve a recorded decision, evidence snapshot, or unfinished
safety and release boundary. Read the current contract and Implementation Status first.
Use a dated record to understand the evidence that was available at its stated snapshot.
The record does not replace a current contract, approve an execution path, or certify the
current `main` branch by itself.

- [Documentation Records](maintenance/documentation-records.md) is the complete date-bearing
 Markdown index for the current snapshot.
- [Development Handoffs](maintenance/development-handoffs.md) is the retained handoff set
 for open implementation and recovery boundaries.
- [Documentation Cleanup Record](maintenance/document-cleanup-inventory.md) is the historical
 cleanup ledger. Deleted captures and completed diaries belong in Git history.

## Language And Localization

All authored documentation prose, headings, tables, navigation labels, and link labels use
English. This applies to maintained contracts as well as retained design, research, testing,
release, and historical records.

Fidelity-sensitive literals remain byte-for-byte reproducible: fenced code, commands, paths,
identifiers, hashes, structured fixture values, and captured logs or user quotations may keep
their original language. When such a literal is retained, the surrounding explanation and a
short English gloss must make its meaning clear. The inventory in
[Documentation Records](maintenance/documentation-records.md#language-migration-signals)
tracks the remaining intentional literal exceptions; it is not a reason to leave authored
prose untranslated.

## Choosing A Document

1. Start with this portal and the [Design Documentation](design/README.md) index.
2. Read the owning contract for behavior and the [Implementation Status](design/governance/implementation-status.md)
 index for delivery state.
3. Read [Release Policy](release/README.md) and the relevant platform guide before making
 a packaging or publication claim.
4. Use [Documentation Records](maintenance/documentation-records.md) and
 [Development Handoffs](maintenance/development-handoffs.md) for historical context.

Every new long-lived document declares its status, owner, last verified date, document
type, canonical replacement when superseded, and code or test anchors.
