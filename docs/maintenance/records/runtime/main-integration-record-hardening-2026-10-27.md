# packaged acceptance main Reliability difference after integration

The baseline is a normal merge that has been saved `d369e4ca`. This page records subsequent repairs and their acceptance boundaries,
Does not replace the original Continuity/pending operational design and does not represent complete packaged acceptance, GUI or release acceptance.

## Five specific gaps

1. **RPC and HTTP use the same authentication boundaries.** When configuring Bearer token, WebSocket
   Upgrade must be authenticated first before entering initialize/subscription/execution distribution. Only Accept Authorization
   header; do not stuff token into query/subprotocol. Local behavior for unconfigured tokens remains unchanged.
   The current browser portal lacks universal Bearer transmission security rejection and does not claim to support authenticated remote UI.
2. **Channel loading error using stable attribution.** transcript refresh/paging, feedback Map, View
   selection and dismiss share the workspace/channel/branch scope key. Capture when request starts
   owner, retain observation/read epoch; topic does not borrow the wrong ownership of root/branch.
3. **Interactive HTML's offline boundaries are enforced by the browser.** CSP is denied by default and only allows inline scripts,
   Styles with explicit local data/blob resources. Trusted wrapper's frame-src limits inner opaque
   srcdoc's own navigation to avoid mistaking connect-src for location/meta-refresh ban.
   Two-tier policy with author bytes ahead, srcdoc fully attribute-encoded, no reliance on pseudo-head scanning or author CSP.
4. **Market index acquisition multiplexing fixed address transmission.** Public network DNS full answer verification, connection IP fixed,
   HTTPS/SNI, per-hop recheck, total deadline, non-successful status rejection, and streaming UTF-8 byte budget are all included
   Host completion; does not use uncontrolled global fetch and does not check character length after full buffering.
5. **Notification cold start loads persistent facts first.** First preferences GET and IM delivery sink
   EnsureLoaded first; the single initial load of the registry is strung together by a shared promise to avoid being late
   The snapshot overwrites the new destination that has been successfully persisted. Disabled destinations will still not be dispatched.

The above does not create new data tables or release permissions, does not rewrite history, and does not automatically replay commands, approvals, or model tasks.
Market transmission, notification product fixes and their testing life cycle are reviewed separately; data cannot be passed through the normal path.
Replace the resource cleanup evidence when startup and shutdown fail.

## Existing evidence and gaps

- RPC: True isolation Host RED 5 fail/2 pass → 44/44, passed narrow independent review.
- Channel ownership: real producer/feedback/consumer RED 11 fail/4 pass → 41/41,
  Passed narrow independent review; full set of Web containing this modification **1020/1020**，typecheck exit 0。
- HTML: new test RED 0/8 → targeting 14/14; contracts full set **112/112**。
  The built-in browser synthesis loopback probe changes from the old strategy of 9 requests to the new production of zero requests.
  All three scenarios inline scripts still run. Real button click blocked by tool nested frame positioning error,
  No claims for full interactivity or packaged GUI passing can be made on this basis.
- New canvas 1.0.13 actually draws and encodes PNG in native Node; keyring 2.1.2 actually loads
  Native module, but no credential entry is constructed and Keychain is not accessed. Not an Electron package for acceptance.
- Market transport: exact-source 13/13; shared transport mix 40 pass, 0 fail/cancel, 1 existing
  parent child-only skip, actual exit 0. The socket/TLS scenario of isolating child processes does indeed work,
  Not proof of public Internet access. The source code has been narrowly reviewed and no remaining product defects have been confirmed.
- NOTICE: Original RED 3 fail/5 pass → directional 8/8; successor dual isolation combo 29/29.
  Subsequently, the early cleanup registration and environment recovery of test fixtures will be added; current notifications, markets and fault injection
  Combination 59/59, zero fail/cancel/skip, 0 actual exits, 27 of which pure VM.
  Fixture independent closure review completed, old N1 and market temp directory cleanup found to be closureable; existing
  Governance while body/close fails may only keep diagnostic constraints on close errors still retained.
  Do not pretend to be a full Daemon or GUI acceptance, nor will you close the following database accidents because of this.

Office fixed input list expanded from 1625 to 1637: ten new runtime reachable inputs, one explicit
type-only diagnostics contract, and a shared authorization helper. Listing an item does not approve its contents.
The original audit map has 68 changes (13 tracked, 55 generated) in the fixed d369 snapshot,
Subsequent fixes will also change the hash; old official records cannot be automatically overwritten. The final accurate difference and testing need to be in
Implement binding after stopping writing, without re-reading all source code whose bytes have not changed, nor relaxing existing audit contracts.
The original source-input combination that finally included the shared authentication helper actually exited normally: 1397/1397,
Zero fail/cancel/skip. Independent static review covers fixed table and three types of negative example wiring, not equal to all new bytes
Content approved. The first read-only proposal is approved:false, approval:null: 12 new items,
71 original input hashes have changed, 1554 have remained unchanged, and 15 native inputs have remained unchanged; the official audit record has not yet been updated.

## Added content differences for localized copywriting

Independently read 39 new articles in 55 languages, totaling 2145 articles, and found that the structure check could not identify
Domain mistranslation: Execution as racing, logging as wood, dictation as dictatorship, and `Ultra`
Translated into character identity. Only 96 values ​​that were confirmed to be incorrect were corrected, covering 12 new keys in 46 locales;
The rest of the old copy, English keys, sourceRevision, sourceHashes, model capabilities and execution enumerations remain unchanged.
There is no full database re-translation, online translation or new translation services.

The original catalog audit, stable byte compiler, and installed tsc all actually exit 0, and the localization is existing
20/20 Test passed. In addition, press d369 for all source objects and add the precise correction list to reconstruct the comparison, and 55 are generated.
The modules all match the original template, with 46 hashes changed and 9 unchanged; the entire Web set will not be re-run due to copywriting changes.
These structural tests do not prove that the semantics are correct. The semantic evidence comes from independent review of content and accurate before-and-after value verification;
Remaining model-assisted language review is not a limitation of native certification for each language.

The first proposal retains and does not cover these 46 new hashes. Successor read-only proposal
`main-integration-office-unapproved-proposal-after-catalog-20261027.json`
It has not yet been approved; the official Office record has not been changed, and subsequent accurate input binding and packaging acceptance are still independent thresholds.

## Test isolation incidents must be retained

The old governance notification test helper did not specify a standalone home/default workspace, in the expanded combination
The packaged acceptance work tree was accessed by mistake. `.ling-stack/ling-stack.sqlite`, and leave migration 191
Write indication; subsequently failed before the daemon started due to a conflict with an existing delegation marker. Can't put
Throwing an error is equivalent to not writing to the database. Lacking a pre-run snapshot, there is no way to prove that other bytes or business records are completely unchanged.

The unisolated entry has been stopped. Do not roll back, clear markers or repair the daily database without authorization. The test helper has been changed to
It has its own temporary workspace/home and restores the environment on all exit paths; subsequent combinations add outer temporary
LING_STACK_HOME protection. The original failure and impact are local
`output/e6-20260928/main-integration-notification-restart-repair-20261027.md` reserve.

## Immutable unfinished boundary

The old QA App still binds the f135 package and does not cover d369 or the above WIP. Mac lock screen blocks normal GUI operations,
Original pending scope case with graceful exit; bypasses lock screen without using alternate driver or terminal. The new package still needs to be finalized
Enter differential review and QA bindings, native/packaged paths, and real client acceptance. H09 Hard output upper limit sum
Personal certification, P3 remaining matrix, and final PR/main verification are not completed due to passing a single test.

CI is not enabled or dispatched according to user requirements; it is not officially released, does not do Windows, and does not upgrade the global gstack.

## Desensitization check of remote backup

The first common checkpoint push was intercepted because the market URL rejected two items in the test.
`user:password` reservation `.test` Sample host, not real credentials. Only available in warehouse
`.gstack-redact-allowlist` Register the two exact original texts matched by the scanner; do not change the test hiding mode,
No wildcarding, no disabling or skipping hooks. Directly call the original scanner to verify: example HIGH from 2 to 0,
Another unregistered synthetic credential still triggers HIGH; the actual push result is read back by the remote end for further confirmation.
