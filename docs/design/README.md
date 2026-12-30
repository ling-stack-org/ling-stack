# Ling Design Documentation

Status: maintained architecture map
Owner: repository maintainers
Last verified: 2026-11-28 (Ling Device Contract Baseline and external connection/protocol coverage)
Document type: governance index
Code and test anchors: the owning contract and pnpm check:docs

This directory is organized around the system boundaries described in the source tree.
Start with the repository architecture, then open the domain that owns the behavior you are changing.
Each domain keeps durable contracts beside its active plans.

## Architecture Domains

- [Governance](governance/README.md) — Delivery status, retained decisions, and documentation governance.
- [Platform](platform/README.md) — Platform kernel, daemon, storage, security, and runtime boundaries.
- [Conversation](conversation/README.md) — Channels, conversations, workflows, transcript, and work history.
- [Agents](agents/README.md) — Agents, teammates, skills, memory, and agent-facing operation.
- [Providers](providers/README.md) — Providers, media, automations, and external work.
- [Clients](clients/README.md) — Web, Desktop, shared UI, themes, and presentation contracts.
- [Integrations](integrations/README.md) — Plugins, Office, Chrome, Cua, Mobile, and device integrations.

## Lifecycle And Authority

- [Implementation Status](governance/implementation-status.md) tracks active delivery, platform closure, and pending decisions.
- [Documentation Records](../maintenance/documentation-records.md) indexes dated snapshots and evidence under docs/maintenance/records/.
- [Development Handoffs](../maintenance/development-handoffs.md) retains bounded transition context for open recovery and native gates.
- [Architecture Decision Records](../adr/README.md) records cross-cutting decisions.

Canonical contracts describe current behavior and ownership. Plans describe unfinished work.
Dated records describe the evidence available at a specific snapshot and do not replace the
current contract or delivery status.

## Naming Rules

Use a capability, boundary, or user-facing surface in a long-lived filename.
Use plans/ for unfinished implementation work and docs/maintenance/records/ for dated
checkpoints, reviews, acceptance snapshots, and evidence indexes.
Internal phase labels are retained only inside historical evidence when needed for traceability.

## Language

Navigation, governance, and new canonical contracts use English. Legacy records can retain
Chinese quotations, fixtures, product copy under review, and fidelity-sensitive evidence.
