# Intergenerational isolation of A34 Desktop availability

Status: True isolation RED→GREEN with subsequent incremental independent review completed; not Office review approval or packaged GUI acceptance.
unique implementation tree `ling-e6-continuation/ling-stack`, the original prepared baseline `360abd58`, actual RED baseline `c557de47`。
The existing Desktop handshake, lease, availability and activation CAS will be used, and no new SQLite table will be added.

## Repair target

In the same host-certified handshake, after the G2 lease has been accepted, even if it is revoked or expired,
Late availability, high sequence, or same sequence retries from G1 also cannot re-enter the current observation.
Old caches also cannot bypass entry verification via retirement/projection retry.

This is an anti-rollback for observation and remediation guidance, not a ready fact or a new execution authorization; existing final live lease,
requestedRevision/activationEpoch CAS, tool and permission verification is maintained. Rejection of old reports does not indicate
Network requests that have been dispatched can be withdrawn, or the old tool has been stopped.

## Module responsibilities

| module | Boundaries need to be modified |
| --- | --- |
| Host desktop-bridge-authority | Holds a legal observation generation high level with the same handshake; access shares fence with getter |
| Desktop availability-publisher | Record the legal snapshot generation; eliminate the old generation before enqueue and real dispatch to prepare the report |
| retirement/composition | Continue to read the authoritative getter; retain the behavior of dedupe, failure retry and turning off effective flags after durable commit |
| Regression testing | Separately prove authority, queue producers, truly isolate HTTP and SQLite projection, and do not treat fixtures as packaged facts. |

## Host contract

- The source of high water is only successful lease/non-ready observations with existing verification and current handshake; invalid,
  stale handshake, TTL/deadline failed candidate cannot advance it.
- The corresponding fence must be established before forwarding and synchronizing the retirement observer; it cannot be assigned just after publish returns.
  The first successful lease without a replacement callback must also be credited.
- revoke, active/read expiry, projection failure and normal restart do not clear accepted high water.
  Only true handshake rotations or authority clear resets; old tuples' clear callbacks cannot be reseeded.
- Generation is judged before sequence. Low-generation identical-sequence cannot bypass the high water mark by using idempotence;
  The same generation has the same content, idempotence, conflict/old serial number rejection, and higher serial number update contract retention.
- getter hides caches below high water; if there are no valid new reports, the existing unknown/desktop will be used_unavailable
  fallback, G2 ready or non-ready reports cannot be constructed out of thin air.

## Desktop contract

- The ready snapshot does not send availability, but the valid generation still establishes the internal intergenerational fence.
  Invalid generation does not pollute the high water, and the legal range of generation follows the existing safe integer / >=0 contract.
- Checked at enqueue and dispatch; requests that have entered the client cannot be withdrawn, and the Host fence is responsible for late admission.
- Do not modify the coordinator to enable/restart intergenerational production, lease release, close drain or error diagnosis isolation.
  The legal gap in the sequence number does not fail; simply adding a serial queue cannot fix the old generation lateness problem.

## Exit evidence

1. R1: Normally accept revoke, read expiry, deadline expiry after G2, reject G1 high sequence number/same sequence number; getter hides the old cache.
2. R2: Legal ready G2 does not send a report but eliminates the later G1; G1 that has been queued but not dispatched is also eliminated after the higher generation appears.
3. R3: Real coordinator enable/restart production G1→G2, interleaved with independent availability queue control; resource fixture-only, does not forge permission facts.
4. R4: Own Daemon HTTP, normal authentication, real isolation SQLite retirement; late old PUT returns 409, health/repair/epoch does not fall back; retry after projection failure still does not consume the old cache.
5. Proximity counter-evidence: Invalid candidates do not affect the high water, new handshake can start from a lower generation, same-generation serial number rules, legal new lease final CAS and invalid effective=false/tools=[] are maintained.

Each layer retains actual logs, exits, source/dist SHA and limits respectively. The original preparation report was
`output/e6-20260928/a34-next-gate-preparation-20261014.md`, retained as historical rather than executive evidence.
There are no new user security options; the total threshold for full subsequent review and approval, fresh packaged macOS, and original packaged acceptance remains unchanged.

## Actual acceptance by this group

Of the four groups of actual RED35 items in the original product, 26 failed, all of which were target semantic failures rather than fixture import issues.
After the minimum modification of the two products, the fresh Daemon/Desktop main direct TS build actually exits 0, and the original 35 directions are all GREEN;
15 complete adjacent files 266/266, zero fail/cancel/skip (including the above 35, no repeated accumulation).
Only modify the Host authority and Desktop publisher, and do not relax the live lease/final activation CAS.
Does not modify the normal coordinator, Core database, permissions or public interfaces.

Author's final report:`output/e6-20260928/a34-final-product-green-20261014.md`，
SHA `517cd679f0203f21ad7b4d5e2db25075088e9f3707b163d26c294c91be8127de`。
Independent final review:`output/e6-20260928/office-full-content-review-20261010/a34-final-incremental-independent-review-20261014.md`，
SHA `b8bd4a35a82a2cc14b4cf6d93a976fd3b93bf4f52f33762d2e5db217b28f741e`，
`PASS_SCOPED_WITH_LIMITS / approved=false`, no residual P1/P2 is confirmed within the range.
This independent review covers the existing implementation contract before the addition of this section; only the true status is supplemented here, and the new document bytes are not assumed to have been independently reviewed.

53 items are frozen and saved: source/dist/test/preload; if dist is changed in subsequent builds, the old SHA cannot be used.
GREEN's owned HOME and accurate Keychain preload guarantee that the original RED zero read will not be reversed, nor will it be native/TCC accepted.
Real Node22/Windows, new macOS package, Office specific user approval and total E6 have not yet been completed; the main CI will not be processed at the user's discretion.
There are no new unresolved product selections for this group.
