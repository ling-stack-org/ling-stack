# Ordinary session long history: Read Turn by admission context

Status: First Real Isolation 14 items 2 Pass/12 Fail Original RED Reserved. Core dual-order cursor and composite index actually passed on 12/12; Daemon's revised original version 14/14, new streaming8/8 and four complete adjacent files passed 79/79; Desktop's complete source-input332/332 passed. Each actual exit is 0 and there are zero failures/skips/cancellations, which are not accumulated with old rounds; it is not a full Daemon or GUI acceptance. Core receipt is`output/e6-20260928/a13-core-cursor-executed-green-20261014.md`, the repair receipt is`output/e6-20260928/a13-actual-green-20261015.md`。

## Problems and Immutable Contracts

After the current collector has selected the legal tail/summary of the shared projector, it still queries the entire thread for up to 500 Turns. If the number reaches 500, the input will be rejected. The persistent history total thus incorrectly controls the admission of new input.
SQLite is not a problem, and there is no need to delete history, create new sessions, or expand model budgets. The current segment, summary, visibility, source water level and whole-group budget policy should be retained, and only the admitted facts and owners required for verification should be read.

This is an improvement over reading long-term persistence facts and does not add legacy implementation compatibility, event reactivation, or external session authority.

## module boundaries

- Core: Provides stable composite cursors for persistent history that really need to be scanned; default`updatedAt DESC,id DESC`, budget folding explicit selection`createdAt DESC,id DESC`, and supports two orders with workspace/thread/timestamp/id composite index. At the same time, the timestamp cannot be missed across pages. The old timestamp cursor behavior is maintained, and the new cursor is missing, foreign, or mixed and is explicitly rejected.
- Daemon private candidate collection module: Read Turn/assignment directly according to the actual admitted Item and source of the projector; summary source refs only perform necessary verification, and cannot be re-admitted since the original text has been overwritten. Legal pre-bootstrap history is stream-filtered along existing strict owner/source/visibility rules and is not fully materialized.
- Collector/hydrator: Maintains the true ownership of Run/Turn, deny signal of canonical narration, 50,000 event hard bound, accurate event watermark, redaction/fingerprint and whole-group budget. Turns assigned but not admitted by the projector do not read events.
- accept/fork: Continue freezing the same SQLite transaction; if capture fails, Turn, Item, assignment, attachment, sequence and snapshot must be rolled back. Idempotent replay reads the original frozen results and does not recapture the new history or inherit new permissions from the parent.
- Desktop: If the authored helper is added, the fixed input list and unified source-only/missing input rejection will be returned; the old Office approval will not be inherited.

## explicitly do not use

Not only delete the 500 guard but use the first 500; do not press`updatedAt < last`Simple page turning; the latest N rounds are not fixed to replace existing admissions; budget is not expanded, summary or history is not deleted, rejected text is not reactivated from RunEvent; capture is not moved out of the atomic accept transaction.
The fact that each page is bounded does not mean that the entire thread object can be accumulated into the memory without bounds. Only admission candidates are materialized; paging must advance in the same read snapshot, and the cursor fails explicitly if it does not advance.

## Necessary order contract for streaming selection

`updatedAt`The cursor only guarantees complete traversal and cannot directly eliminate whole-group budget candidates based on this. The final history is selected in the order of creation: when creating A/B/C, size 4/7/6, and budget 10, if the update order is A then B and then C, if A is eliminated early, the correct C+A will be missed.

Therefore, strict legacy scanning must add explicit`createdAt DESC,id DESC`Ordered reading mode, and merged into the same tuple with assigned admission candidates. ID comparison must be consistent with SQLite BINARY, do not use JS `localeCompare`Pretend to be in the same order; this only affects new captures, frozen snapshots/fork seeds are not recalculated.

Only one Turn complete group is collapsed at a time, and the owner, selectedRun, canonical deny, summary coverage and watermark rules in pure hydrator are reused. The global remaining text budget is consumed in descending order; groups that are too large are skipped and smaller old groups continue to be tried; summary participates in the budget last according to the original contract and is finally ranked before the text history. You cannot reserve a budget for summary first.

The assigned candidate only accesses the owner directly based on the source and projector admitted Item; the summary source owner is verified separately, and the overwritten text or event is not re-admitted. Legacy only scans when the existing unique bootstrap segment contract is established. If the conditions are not met, only the cursor is advanced and all thread objects are not retained.

The 50K event bounds for a single capture cannot be reset by group or page. Only the selected entries/refs/watermarks are retained. The diagnostics of the legacy unreserved group are aggregated by code. The assigned diagnostics still retain the specific turnId. Zero text entries/huge refs also consume memory: the final snapshot of the new capture is limited to 2,000,000 UTF-8 serialized bytes, and the collector also independently accumulates entries/refs/diagnostics bytes when retaining the group; if it exceeds the limit, it must fail explicitly and roll back the complete accept/fork, and the source cannot be lost silently. This order of magnitude follows the existing 2M scale of fork, but the number of JS characters cannot be mistaken for the number of bytes. The readback semantics of frozen snapshots are not changed; single page/current group/original 50K events are still independent bounds, and no global byte limit is claimed for any original single row or event payload.

The worst legacy scan time is still O (number of legacy rows); this group eliminates permanent 500 rejections and unbounded materialization, and does not promise constant query time. The above interface/budget and pure function split are necessary to implement the contract, and no new services or sessions are introduced.

## Verification gate

### Default segment ownership cannot read metadata update time

The complete 101 items compiled independently from the clean A13 branch were 100 pass and T05 fail the first time. Confirmed that new and old segment pointer fixes are updated simultaneously after explicitly moving the latest Turn `context_segments.updated_at`;The old default selection is therefore determined by a random UUID, which is not stable-proof on the previous pass. The new bidirectional switching regression preserves this true RED without adjusting the original T05 assertion.

New inputs inherit by default the effective segment of the Turn to which the most recent canonical source user Item belongs: the persistent Item of the same thread `sequence DESC` The driver reads only the assignment and active segments of the latest revision of each Turn, and verifies the workspace/thread of source/Turn/assignment/segment. Updates to old segment pointers, summary maintenance, UUID sizes, or late correction times for older Turns are not authorities for switching the current context; the latest source moved back to the original segment will still correctly inherit the original segment, and the old source may not hijack newer sessions. Do not rebuild segments from unowned legacy sources; create new segments based on existing bootstrap transactions when there is no valid canonical active ownership, and do not select historical empty segments. SQLite scans existing indexes in thread/sequence in reverse order and queries owner-by-owner indexes. It is forbidden to materialize all assignments first and then sort them. In the worst case, if a valid segment cannot be found, the source still needs to be scanned, and constant queries are not declared. No new tables are added, frozen snapshots are not modified, and batches are not displayed as segmented facts.

First execute the isolation fixture composed of the real public producer, and record the fixture error, 500guard and actual arrival stage respectively; the first original failure and owned SQLite are retained, and there is no need to risk product RED on import failure.
Covers 499 control, 500/501 new input, same thread continuous 499→500→501, summary, segment and visibility isolation, same timestamp deep page, budget whole-group rejection, dual connection WAL water level, reopen replay, frozen fork, and complete rollback/safety retry for snapshot INSERT failure.
first evidence run explicit`LING_A13_KEEP_FIXTURES=1`, the output is exactly owned root; do not use daily DB/Provider/Keychain or external network.

First RED receipt:`output/e6-20260928/a13-first-actual-red-20261014.md`. T01 control and T09 reopen are idempotent; T08 RunEvent hook, T11 INSERT injection and the second half of T10 fork have not arrived and are not counted as coverage in advance.

Promote the product according to actual RED; add positive and negative examples of Core cursor after the revision, and run the original normal context/input/hydrator/fork and Core accepted/context/Turn/fork-seed as necessary. The final independent review is separated from the limited save, Office specific approval, and fresh packaged macOS acceptance; the main CI is not enabled and does not wait.

A14 terminal_The report fork variant is rebuilt with the B-007 summary and is not listed in this group by relaxing its validator or source fence. There are currently no new unresolved product decisions.
