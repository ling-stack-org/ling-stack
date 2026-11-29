# H10: Codex open source implementation comparison, 2026-10-18

This record answers the question "Is there a Codex open source implementation for R1–R4 that can be used for reference?" It is the source code verification result,
Not an H10 budget decision approval, nor an implementation or acceptance record of Ling dynamic delegation.
Existing persistence foundation and master plan see
[H10 checkpoint](evaluation-delegation-storage-checkpoint-2026-10-09.md) and
[Evaluation gap closure plan](../../../design/platform/plans/evaluation-gap-closure-plan.md)。

## Fixed source

- `openai/codex` This GitHub API read version:
  `8c076942cb70fba8e5c4732c23f1faabc4aed484`。
- official [Subagents Documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents)
  Actually read, confirming parent sandbox/approval inheritance and concurrency configuration.
- The following judgments come from the actual source code reading of the corresponding version; no Codex Rust test was performed.
  Test files only serve as upstream evidence of behavioral specifications.

## R1: There is a direct reference to the shared root budget, and the persistence reservation contract still needs to be implemented by Ling

[rollout_budget.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/rollout_budget.rs)
use `OnceLock<Mutex<RolloutBudgetState>>` Manage the shared budget of a root-thread session tree.
`configure` pass `get_or_init` initialization;`record_usage` Increase usage within the same lock.
it uses legal `codex_rollout_budget_units`, otherwise the token unit is calculated according to the sampling/prefill weight.
Negative or non-finite provider units are rejected. The weighted units here are not equal to the monetary amount.

[runtime.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/control/runtime.rs)
Will `Arc<RolloutBudget>` put on share `LocalAgentRuntime`；
[budget.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/control/budget.rs)
Return when the quota is exhausted `SessionBudgetExceeded`。
upstream [rollout_budget test](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/tests/suite/rollout_budget.rs)
Include `subagent_usage_draws_from_the_shared_budget` and
`exhausted_budget_fails_current_and_later_turns`。

Lessons learned: Authoritative counts are shared across the tree, concurrent updates are serialized, and budget exhaustion becomes a real error.
The usage ledger implemented this time is in memory and is accounted for according to the response usage; it does not prove what Ling requires.
SQLite root snapshot, pre-spawn fee/token reservation, settlement and crash/reopen contracts implemented.

## R2: Waiting timeout and task deadline must be distinguished

[multi_agents/wait.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/tools/handlers/multi_agents/wait.rs)
verify and clamp `timeout_ms`, using Tokio `Instant` and `timeout_at` Limit this wait.
This is a timeout for the observation operation and cannot be used to claim that the entire Agent tree has expired, been canceled, or that the tool has been stopped.

In the above budget and Agent runtime modules, there is no confirmation that Ling mentioned
"RootRun freezes the absolute deadline, restarting does not extend" the same persistence contract.
This conclusion is limited to the scope of this reading and does not claim that the entire Codex product has no other time constraints.
Ling's persistence deadline is a design proposed for its own durable run recovery semantics.

## R3: No equivalent price list and fee reservation have been verified.

The shared budget read this time is based on token/weighted units and is not confirmed by provider/base URL/model
The realization of frozen currency unit price, pre-spawn reserved amount and fixed price settlement.
The provider's budget units or token usage cannot be directly regarded as US dollars.

Ling uses a custom Provider/relay. If the amount limit is configured, the trusted price source still needs to be specified.
Reject when price is unknown cost-budgeted spawn is Ling's proposed contract and should not be marked as a Codex original implementation.
It does not affect token/time-only controlled processes allowed by the policy.

## R4: There is a direct reference to inheriting the current effective configuration, and the precise rules for recovery are not exactly the same.

[child_config.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/child_config.rs)
Create a child snapshot from the effective configuration of the parent round, and set the model according to the current step.
`apply_spawn_agent_runtime_overrides` Explicitly copy the current approval, cwd and permission-profile snapshot,
Avoid stale config causing the provider/permissions of the child Agent to be inconsistent with the parent.

[control/spawn.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/control/spawn.rs)
At the cold reload interface, the parent owner is also checked and the effective permission profiles are intersected.
Therefore, Codex cannot be described as "when restored, the old permissions will always be copied completely and the current authority will no longer be verified."

Ling should save the child's initial effective authority and superimpose the current revocation/restriction verification upon recovery;
New permissions added by the parent later cannot automatically expand the authority of the old child.
In SQLite, transaction freezing effective values ​​are the same as child creation, which is the persistence part that Ling's current architecture needs to implement.

## You should also learn directly from the exception life cycle

- [registry.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/registry.rs)：
  `reserve_spawn_slot` Use CAS to reserve concurrent quotas before creation; uncommitted `SpawnReservation`
  The quota and path/nickname reservation are returned when dropping.
- [spawn_guard.rs](https://github.com/openai/codex/blob/8c076942cb70fba8e5c4732c23f1faabc4aed484/codex-rs/core/src/agent/control/spawn_guard.rs)：
  After provisional child fails/cancels, perform shutdown, discard persistence, wait for Open edge to be written in transit, and then write Closed.
  Prevent late Open to restore the cleaned child to the active node. Cleanup failures are logged.
- `control/runtime.rs`: Stop new admissions when closing, trigger tree-wide cancellation, and wait for tracked members.
  Collect bounded shutdown failures. A stable shutdown report is obtained only after the drain has completed.

## Judgment when checking source code (2026-10-18, decision status is covered in the next section)

R1's shared root budget and R4's current permission inheritance have clear source code references; R2's root-level durable deadline,
R3's amount budget, and Ling's transaction reservation/settlement cannot pretend to be a verified Codex implementation.
Product decisions for R1–R4 are still pending; the user’s response this time was to request source code verification without selecting the approval option.
The dynamic child producer remains closed, and existing static channel collaboration and other packaged acceptance work continues to advance.

## User decision update: 2026-10-19

After explaining the above source code boundaries, the user clearly replied:**“Adopt four rules and proceed with H10 (recommended)”**。
This overwrites the pending status of R1–R4 in the previous section and the old checkpoint; historical unanswered records are retained and will not be written as approved at that time.

1. **R1**: Host persists an immutable total budget snapshot when RootRun starts access; the entire tree shares an authoritative ledger.
   child creation and capacity reservation in the same transaction. Editable Goals are not executive budget authorities that can be subsequently overwritten.
2. **R2**: The entire tree shares an absolute root-level deadline, and the child cannot be later than the root deadline; do not pretend to cancel when waiting for timeout.
   Restarting cannot reset or extend deadlines.
3. **R3**: The amount budget uses the trusted price list of Host versioning and scope binding and freezes the basis;
   If the price is unknown, only cost-budgeted spawn will be rejected, and the token/time mode allowed by the policy will not be disabled.
   Weighted token units are still not regarded as amounts; external settlement is unknown and cannot be falsely reported as refunded or as zero.
4. **R4**: The effective permissions and budget after inheritance are fixed with the same transaction when the child is created; the current revoked permissions will still be verified when restored.
   New permissions of the parent cannot automatically extend the permissions of the old child.

This selection determines the structure rules and does not authorize the fabrication of any numerical quota, price or model usage.
Realize the reuse of the existing Core/Daemon boundary without adding a second set of orchestrator; concurrency excess, failure rollback,
Late settlement, restarts, permission drift and repeated spawns all require isolation testing evidence.
H10 product chain, H11/H12 and packaged acceptance have not yet been completed, dynamic child producer **remain closed**，
Until the real authoritative producer and corresponding gates are completed. Work continues on static channels and other packaged acceptances.
