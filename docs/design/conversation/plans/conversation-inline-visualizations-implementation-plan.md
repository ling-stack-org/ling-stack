# In-session visualization implementation plan

Functions and interactions are subject to [In-session visual design](../conversation-inline-visualizations.md). Each step begins with verifiable user behavior. Delivered from the same independent branch, the entire scope of influence is verified by PR.

| Sequence | Modules and Delivery | Export |
| --- | --- | --- |
| 1 | Contracts define bounded documents. Core saves immutable content and Run, Thread, Turn, and message ownership in the workspace SQLite. UI Core parse only recognizes top-level independent references. | Location, reference deduplication, upper limit, idempotence, and persistence restart tests passed. |
| 2 | Daemon implements policy-constrained publishing tools and per-message reading services. Pi registration and recovery official tool description, Web Timeline reuse isolation preview. | The reply is readable after submission, and running and cross-session requests are rejected. Playwright validates switching, folding, script authorization and closing. |
| 3 | Pairing Gateway and Remote Client negotiate read-only commands, transmitted on demand using existing authentication sessions. Mobile message access independent WebView. | Compatibility between old and new gateways, digest verification, binding revocation and reread coverage after disconnection. Document actual evidence of iOS/Android builds, emulators, and real devices respectively. |
| 4 | Verify the existing reply production paths for general conversations, channels, and private chats with teammates. Check the managed runner's registration contract and support matrix. | Read in the same message scope, old clients display text. Explicitly supported production surfaces and runners. |
| 5 | Updated design, usage behavior and API documentation. Use repository TypeScript checks, regressions, browser, documentation and dependency checks. | The PR's change scope, applicable platforms, verification results, and on-site gaps can be tracked and merged after all applicable CIs are approved. |

## In-place scripting and large document delivery

| Module | Acceptance |
| --- | --- |
| Pi, Daemon, SQLite | Preserves inline HTML input, supports workspace staging files for the current Run. Verify file authorization, real tool execution, read the same Run file, format and size verification, content snapshot, old library migration and reopening. |
| Web and Desktop | Start and stop scripts in the text, expand to maintain single instance and independent authorization. Manipulate canvas and HTML controls with self-contained WebGL examples, verify refresh, keyboard, narrow screen and logging. |
| Gateway and Mobile | Test chunking negotiation, raw byte boundaries, merged integrity checks, rejection of expiration and cross-session readback, disconnection and legacy client behavior. Record the coverage of network association debugging and real machine verification respectively. |

## Verify records

| Scope | Evidence |
| --- | --- |
| Releases and History | [Pi SDK Test](../../../../packages/runner-pi/test/sdk-tool-result.test.ts) Execute real tool calls and verify receipts and logs. [Daemon integration test](../../../../packages/daemon/test/conversation-visualization.test.ts) covers ordinary conversations, channels, teammate private chats, SQLite reopening and reading by message. Covers idempotence, conflicts, uncommitted rejections, expired versions, and cross-session rejections. Model output is provided by the test fixture. |
| Migration and continuation | Historical migration tests are upgraded from the old architecture and retain the original data and constraints. The continued run after the user answers uses the frozen tool set and is released by the current execution owner. |
| Web and Desktop | [Chromium End-to-End Test](../../../../apps/web/e2e/conversation-visualization.spec.ts) and the native Electron development renderer covering text order, HTML controls, expansion and focus restoration, script switches, and refresh. Interaction with the Desktop installation is still to be verified. |
| Pairing Protocol | Daemon's authentication WebSocket integration test covers post-negotiation read and non-negotiation rejection. [Remote Client Test](../../../../packages/remote-client/test/client.test.ts) Covers old PC downgrade, read with digest and verification failure. |
| Native builds | Native builds via iOS unsigned real-device target builds and Android arm64 APK builds. macOS WebKit validates iOS offline rules and static rendering of native WebView documents. Signature distribution, iOS/Android device pairing, cross-network readback and WebView touch acceptance are still to be verified. |
| In-place scripts and large documentation | Local test provider drives the real Pi SDK and Daemon, publishing WebGL samples through existing writing and command tools. The original sample was 743,628 bytes, and after being increased to 5,000,000 bytes, both Chromium and macOS Electron development versions verified the script start and stop, button operations, and refresh restart in the text. Chromium also covers narrow screens. [Migration test](../../../../packages/core/test/conversation-visualization-migration.test.ts) and [Pairing protocol test](../../../../packages/daemon/test/conversation-visualization.test.ts) cover the old library, allowed file writing, over-limit rejection, four full readbacks for a single connection, retryable current limiting and old client degradation. |
| 5 MB Mobile Verification | The Remote Client used by the mobile client reads back 39 blocks of the same 5,000,000-byte document through local authentication and verifies the digest. macOS WKWebView uses the mobile version to preview documents offline, check the end of the document, native collapse controls and disable scripts. iOS unsigned real machine target build and Android Expo JS packaging passed. Real-phone operation and cross-network readback are still to be verified. |
