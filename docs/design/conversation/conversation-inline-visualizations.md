# In-session visual design

Status: Pi release, SQLite session history, Web/Desktop text script start and stop, and paired Mobile chunked readback are all accessed. For the verification scope, see [Implementation Plan](plans/conversation-inline-visualizations-implementation-plan.md#verify-records).

## user experience

When a user asks Ling to create a clickable interface diagram, chart, or widget, the assistant can place it between any paragraph of the reply. The switching of "Current Session/Project Overview" and the folding effect of "View Changes" are directly displayed in the text. The sample prototype uses "sample data" to mark the data properties. "View Changes" only expands the schematic content within the prototype.

Web and Desktop use the same message rendering component. Wide display uses the available width of the current message body, and larger visualizations can be expanded into independent reading panels. Scripted visualizations provide "run interactive preview" and stop entry on the card, and buttons and canvas are displayed along with the HTML. Authors can use responsive layouts to fit narrow windows. After closing the Web/Desktop expanded view, the focus returns to its original position. The mobile phone displays the title and "Open Visualization" in the same position, and after opening, the summary and content can be read on demand. The client passes the current theme to the preview.

```text
Normal assistant reply
  These two views can share the existing work-summary entry point.

  ┌─ Interface sketch · sample data ─────── Expand ┐
  │  [Current session]  [Project overview]          │
  │  Current session · ling-stack                  │
  │  ▸ View changes                                │
  └─────────────────────────────────────────┘

  The two views serve session operations and project browsing respectively.
```

| Content | Text | Expand |
| --- | --- | --- |
| Native HTML controls, CSS, static charts | Directly operate radio switching, folding and other controls | The same content can be rearranged according to the available width |
| Script charts, calculators, simulators | Static display on the first screen. Web/Desktop users can start or stop scripts in place. Mobile displays a static first screen and computer operation prompts after opening | Web/Desktop enables scripts separately in the expanded view |
| The product is unreadable, the client does not support it, or the connection is interrupted | Keep the text and reference position, display the corresponding prompt, and try again if there is a recovery path | Reconnect the mobile phone and re-verify the session permissions before retrieving the content |

Pi can generate visualizations for general user-initiated conversations, teammate private messages, and channel replies on PC. Codex app-server and other execution engines are not yet plugged into publishing tools. The paired phone can read visualizations that the PC has submitted and currently has access to, and the channel read overrides the default session for the current Remote Gateway projection. Text replies initiated remotely by mobile phones continue to have the current zero tool execution permissions.

## Existing foundation and implementation options

- Ling's `html_interactive` already disables scripts by default in file previews and enables interaction for specified documents. Reuse the permissions model of [HTML Preview Component](../../../apps/web/src/shared/conversation/preview/ArtifactPreview.tsx) and [Isolated Document Construction](../../../packages/contracts/src/artifacts.ts).
- [Message body parsing](../../../packages/conversation-ui-core/src/message-body.ts) and [Shared message rendering](../../../apps/web/src/shared/conversation/timeline/ConversationTimelineMessageRenderer.tsx) have code, Mermaid, and formula coverage. Visualizations join this layer, conforming to the [Session Surface Contract](conversation-surface-contract.md). The [Inline Video](../../../apps/web/src/features/workspace/NormalConversationFeed.tsx) of a normal session already has a product text consumption path, and you can refer to its loading and view status.
- [Normal session body submission](../../../packages/core/src/storage/sqlite/normal-run-narration-publication.ts) generates a formal message from a durable run event and checks the body for consistency with the same committed narration. Authors use short citations in their answers, and the submission path continues to save the text as is.
- [Mobile Remote Access](../integrations/mobile-remote-access.md) only synchronizes restricted projections, the message body has a limit of 32 KiB, and the upper limit of a single frame is 256 KiB. The client reads the product text in the same pairing session, and the historical snapshot only carries short references.

Another approach is to send the HTML as Markdown code blocks and render them directly on each client. This saves a single read, but brings a large document into streaming messages, snapshots, replication, and model history. It is also difficult to distinguish between "introducing an HTML writing method" and "releasing a product." You can also define a unified JSON format for charts, tabs, and folding controls and render them natively on all terminals. It is suitable for fixed control sets, and will continue to add cross-end components for custom diagrams, calculators and charts. Choose **Self-contained HTML product + text quotation + isolated preview**, reuse general preview first, and then consider special components according to usage.

## Generate, submit and read

```mermaid
flowchart LR
  A["Assistant submits visualization"] --> B["Daemon validates the active Run and saves the artifact"]
  B --> C["Tool returns artifact ID and Markdown reference"]
  C --> D["Assistant places the reference in the message body"]
  D --> E["Existing session flow submits the message"]
  E --> F["Web / Desktop shared message block"]
  E --> G["Mobile paired-session message block"]
  F --> H["Read artifact under message and session permissions"]
  G --> H
  H --> I["Isolated preview"]
```

### Author interface

The helper calls `conversation_visualization_create` within a supported session Run. Access multiplexing [Session Media Tool](../../../packages/daemon/src/features/media/conversation-tool-handler.ts) in-Run registration and authorization mode. The Daemon gets the workspace, actual thread, turn, run, attempt, and participants from the calling context. The tool is only registered when supported by the runner and allowed by the execution policy, and stops writing after permission revocation, Attempt stop, or reply right transfer. The posting target is always the current reply.

```ts
type CreateConversationVisualization = {
  title: string;
  summary: string;
  layout?: "standard" | "wide";
  interaction?: "native" | "script";
  preferredHeight?: number;
} & ({ html: string } | { sourceFile: string });

type CreatedConversationVisualization = {
  artifactId: string;
  markdown: string;
};
```

The title and abstract are plain text. Limits are 240 UTF-8 bytes for header, 768 bytes for summary, 5,000,000 UTF-8 bytes (5 MB) for HTML, and 4 artifacts per run. Prioritize using an abstract in the same language as the main text to describe the conclusion or purpose of the chart. `interaction` defaults to `native`, which determines whether the client provides an entry for running scripts. `preferredHeight` Optional for Web/Desktop, limited to 160–640 CSS px, default 360. Distinguishable errors are returned for over-limit, illegal format, and persistence failure. The assistant can reduce the content and try again, or it can continue to use text explanations. HTML is saved with strict UTF-8 and range validation, and checks for existing self-contained HTML resources are inherited. Resource checking and runtime isolation are independent of each other. Authors should provide effective above-the-fold content, graphics should have readable summaries, and semantic HTML controls should be preferred for common operations.

When publishing larger files, the assistant uses existing file tools or approved build commands to generate self-contained HTML at `.ling/artifacts/visualizations/<runId>/` in the execution workspace, submitting the file name via `sourceFile`. Writes inherit file permissions from Run. Daemon only accepts ordinary `.html` files directly belonging to the directory, verifies the path, file identity, size and reads the fixed snapshot. Source files remain in the execution workspace. Message and post receipts only save references or metadata. Read from SQLite after commit, allowing playback even if the source file is later modified or deleted. Build conventions are provided with publishing tools.

The returned Markdown form is as follows. Copy it to a separate paragraph in the body of the assistant to locate it.

<a id="ling-visualization-v1-viz_268e8119548048369a4328011c8fe398"></a>

```markdown
[Visualization preview](#ling-visualization-v1-viz_268e8119548048369a4328011c8fe398)
```

- Identifies top-level, single-link dedicated paragraphs on the Markdown AST of `conversation-ui-core`, excluding quotes, lists, code blocks, and normal links. Provide a shared reference reading function for Daemon authorized reading and client parsing. Parsing turns off this capability by default, and is only enabled by callers that provide real assistant message context. User and system messages only display link labels. Old clients also display labels.
- Only submitted, visible helper bodies have loadable references. The streaming stage can display labels, but does not read products or execute scripts. After submission, the client renders in text order, and the same ID in the same text is only mounted once. When the tool results do not enter the text, there are no additional results blocks in the chat.
- Formal messages are saved as short Markdown quotes, and copy and export follow the Markdown or normal text path of each client. Reference, forward, and fork-inherited contexts are still subject to the read permissions of the original session. When publishing to another session, you should generate your own artifact for that session.

### Durable storage and ownership

The `conversation_visualizations` table of the workspace SQLite uses the product ID as the primary key and stores HTML BLOB, SHA-256, title, summary, display parameters, and Run, workspace, real thread, round, and message IDs. A separate session preview service reads content on demand. Normal Run products, file previews, and attachment lists use their own data paths.

When migrating from the 128 KiB format, rebuild the table and copy immutable records within a single transaction, preserving record IDs, holding relationships, checksums, indexes, and foreign key cleanup. The original replies and remote references of the installation environment can continue to be read.

- Verify execution ownership and write products within the same SQLite write transaction. Host derives the stable ID from `runId + toolCallId`. Replays of the same request return the same ID, and conflicts are returned when the same calling identity carries different normalized inputs. Reference to the assistant after the transaction is committed. The parameters Pi posts to the Run tool event only contain the header and byte count.
- Use committed messages as proof of publication. The read also verifies the workspace and visibility, the actual thread and round, the Run owned by the submitted helper message, the first four deduplicated references in the text, and the product owner. The client uses the same citation cap, and additional citations still show labels. Channel topic/branch parses the real sub-thread, teammate private chat and nested Agent are only bound by the participant who actually owns the reply and Run. Merely matching `cwd` or the product ID does not constitute authorization.
- Regenerated replies have new Run and Product IDs. Readability after submission, replacement, or archiving depends on the actual message version and session permissions. Unreferenced artifacts remain with the Run that owns them, and are cleaned up by the SQLite foreign key cascade when Run, real thread, turn, or workspace records are deleted.
- Post-crash recovery reuses existing durable message commits. When the product already exists and the reply has not yet been submitted, the replay can continue to reference the same content; when the text is damaged and the content is damaged, "Visualization Unavailable" is displayed, which does not affect the text of the same reply. Content versions cannot be overwritten. Checksum failure is diagnosed by product unavailable.

### Read and cross-device compatible

Web/Desktop Preview requested by authenticated Daemon client by `workspace + threadId + messageId + messageRevision + artifactId`. The mobile client sends a read-only command through the existing Gateway with the parameters of the paired workspace, `conversationId`, `messageId`, `messageRevision` and `artifactId`. If the versions are inconsistent, refresh the message and then read it again. The actual session and message are parsed by the existing visibility policy of the Gateway and then the same authorized read service is called. Command results are returned via `command.completed` within the current authentication session and associated with the request, separate from snapshot, delta, and recovery cursors. Permissions are rechecked for every read and chunk.

- The mobile phone first requests `feature=conversation.visualization.v1` in `/v1/auth/challenge`, and the client that supports chunking then appends `feature=conversation.visualization.chunks.v1`. Gateway only grants capabilities requested by the client and supported by both parties, and incorporates ordered `negotiatedFeatures` into gateway signatures and device proofs. The old Gateway still recognizes the first parameter. Combinations without visualization capabilities continue to display labels.
- `conversation.visualization.read` Continues reading documents up to 128 KiB, providing the height range supported by older clients. Returns `payload_too_large` when the old limit is exceeded. Clients that negotiate chunking use `conversation.visualization.read_chunk` to read at the original byte offset, and SQLite directly returns the requested BLOB slice. Maximum 128 KiB per block, maximum 39 blocks. Each result comes with document metadata, offset, total document length and SHA-256, raw bytes are base64url encoded with no padding, and the server retains a 256 KiB frame limit. The client sends a cumulative confirmation for the block acceptance and result, verifies the document identity, offset, block length and summary, and then verifies and strictly decodes UTF-8 after receiving them all. Chunked reads use a separate budget of 156 blocks per minute. A retryable error is returned when the Gateway exceeds the limit, and other session commands continue to use their respective quotas.
- The phone requests content when the card is expanded, and messages and offline snapshots only record references. The currently open preview holds HTML in memory. Close the preview and abandon the remaining readback when the connection is interrupted, the workspace is unbound, you leave the message, or the app enters the background.
- [Authorization Session Facade](../../../packages/daemon/src/features/remote-access/conversation-facade.ts), [Remote Protocol Type](../../../packages/contracts/src/remote-access.ts) and [Remote Client](../../../packages/remote-client/src/client.ts) are responsible for their respective scopes, verification and compatibility. Existing paired transmissions are used across networks, HTML does not use independent temporary external links, and mobile phones do not access the general Daemon port.

## Preview boundaries and performance

- Web/Desktop reuses existing iframe and CSP constructs. Scripting is turned off by default. After the user clicks "Run Interactive Preview" on the current text card or expanded view, the document script will only run in the currently mounted preview. Destroy the running iframe and restore the static preview after changing content, leaving the current view, or clicking Stop. The authorization corresponds to the current device, message version, and precise content digest. Existing resource CSP constrains resources and navigation, and the script entry retains existing trust prompts.
- iOS/Android uses a dedicated, JS call bridge-less WebView. Declare resource policies before author content when loading. Scripts and document iframes are always disabled on both ends, and external navigation is blocked. iOS uses non-persistent data storage and WebKit resource interception rules. Android disables file access, Content Provider access, and network resource loading.
- User content is not injected into the Ling main page DOM, previews do not carry tokens, workspace paths or device keys, and tools, files or network proxy interfaces are not exposed. Does not receive Host messages from author pages to resize or trigger actions. Inline content is accommodated by a bounded height, and longer content is "expanded" to use a separate scroll area. The client only provides theme tokens and local styles.
- Web/Desktop gets the document when the message is close to the visible area. In-flight requests for the same workspace, message revision, and artifact ID are merged. Release the iframe when the component is unloaded and ignore subsequent asynchronous responses. Only one preview is mounted when expanded. Body scroll anchors inherit the shared Timeline's deferred content measurement. The phone only creates a WebView for the open visualization.
- Use four independent boundaries of type verification, write permission, read permission, and rendering strategy to handle different errors. The interface distinguishes between disconnection, loading failure, missing or unauthorized access, and client version unsupported; missing and unauthorized access use the same external response. Diagnostics only record status code, scoped ID, time taken, and size.

## Acceptance criteria

| Acceptance | Actions that must be demonstrated |
| --- | --- |
| Generation and playback | The assistant tool generates real products and displays accurately between two paragraphs of text; you can continue to reply if you fail; there are no duplicate products for repeated calls and submission replays; ordinary message synchronization, tool receipts and Run public events only have references or metadata; you can read back after refreshing or restarting the PC |
| Existing boundaries | Uncommitted, fake quotes, user messages, quote blocks, code blocks, and out-of-scope requests will not load HTML; new replies after retries display new products; private chats and channel branches are not mutually readable |
| Interaction and isolation | When scripts are disabled by default, tabs can be switched and differences can be expanded; the script calculator is available after the corresponding document is allowed; close and open again to confirm; verify resources, navigation, storage, Host API and permission revocation boundaries |
| Large Documents and In-Place Scripts | Publish a 5 MB self-contained WebGL example over Pi, start, operate, stop, and refresh within the context of the Web and Desktop assistants. Verify legacy library upgrades, 5,000,001 byte rejections, same-version chunked readbacks, chunk budgets, cancellations, and legacy client downgrades |
| Window and scrolling | Light color and dark color, narrow window, keyboard, touch, focus recovery after expansion; multiple visualizations in the history will not read all the content in advance, and the layout is stable when returning to the anchor point |
| Mobile and Compatible | Real devices have been verified separately for iOS and Android, and each uses Wi-Fi and another network to open the same reply with a pairing path; restarting the PC, disconnecting the connection, revoking the pairing, and mixing old and new clients are all downgraded as designed |
| Regression and coverage | Markdown, file preview, Mermaid, and video are normal; the new TypeScript use case is discovered by the runner and covered by type checking and corresponding CI stages |

Prioritize reuse of [Existing HTML Preview End-to-End Use Case](../../../apps/web/e2e/gen-ui-interactive-artifact.spec.ts) and [HTML Preview Isolation Use Case](../../../packages/contracts/test/interactive-html-isolation.test.ts). During implementation, new tests are added that can prove tool access, ownership, protocol compatibility, text location, and real machine interaction. Run the affected package and client verification according to the [Verification Requirements](../../../CONTRIBUTING.md#validation) of the "Contribution Guide".
