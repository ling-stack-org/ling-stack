# Detailed design of multi-session under channel

Status: product and architecture contract; isolated packaged persistence verified on 0.1.3; final repair candidate and landing pending
Owner: repository maintainers
Last verified: 2026-10-30 (real packaged migration, independent history/drafts, archive/restore and normal quit/restart on isolated 0.1.3; final repairs pending)
Document type: explanation and contract reference
Canonical replacement: This article has the product entrance, independent session semantics and compatibility solution for multi-session under the channel; supplement
Conversation Surface Taxonomy and Continuity v2, do not replace timeline, execution or approval protocols.
Code and test anchors: See "Pre-implementation baseline and delivery entry" and "Implementation boundaries and acceptance".

Related docs:

- [Implementation plan](plans/channel-sessions-implementation-plan.md)
- [Interface wireframe and navigation](#45-interface-wireframe-and-navigation)
- [Interaction status and feedback](#47-interaction-status-and-feedback)
- [Conversation Surface Taxonomy](conversation-surface-taxonomy.md)
- [Channel Conversation Continuity v2](channel-conversation-continuity-v2.md)
- [Conversation Surface Contract](conversation-surface-contract.md)
- [Session Level Full Access Confirmation](conversation-session-full-access-confirmation.md)
- [Multi-Channel Concurrency](../platform/multi-channel-concurrency.md)
- [Ling Memory v1](../platform/ling-memory-v1.md)
- [Managed Worktree Lifecycle](../platform/managed-worktree-lifecycle.md)

## 1. Goals and Scope

The channel serves as a container for long-term projects or work scenarios. Users can create multiple conversations under the channel to advance specific matters respectively.
Channels manage shared configurations and sessions manage conversation continuity. Users can return to any session and continue working.

Adopt the hierarchical relationship proposed by the user "similar to multiple sessions under the Codex project": the channel is the container and the session is the daily work
Entrance. The product name continues to use "channel"; the interface follows Ling's existing sidebar, conversation area and right work panel.

This article defines delivery objectives. Implementation progress is tracked by [Implementation Plan](plans/channel-sessions-implementation-plan.md); the design itself does not mean that the function has passed operational or release acceptance.

The first edition includes:

- Default session and multiple named sessions under a channel; create, rename, switch, archive and restore.
- Independent history, contextual compression, drafts, streaming replies, unread marking and running status attribution.
- Clear boundaries for shared channel configurations and data, as well as source location for approvals, tasks, and products.
- Compatibility with existing channel master chats, channel branches, links and APIs.

The first version maintains the existing entrances for normal conversations and private chats with teammates. Move sessions across channels, automatically merge sessions, configure teammate lineups by session,
Automatic worktree creation for each session, new forked UI and cross-session reference selectors to stay in subsequent scopes.
Existing forks have the ability to continue to follow the original contract.

## 2. Pre-implementation baseline and delivery portal

The following records are based on the design; the implementation status and verification results are subject to the implementation plan.

| Evidence | There is already a foundation in the design | The implementation point of this implementation |
| --- | --- | --- |
| [ChannelBranch type](../../../packages/core/src/workspace-types.ts) | Save `channelId`, name, lifecycle and `rootThreadId` | Preserve compatible directory, product entry uses "session" semantics |
| [Channel routing](../../../packages/daemon/src/features/channels/routes.ts) | Create `LingThread` when creating a branch; support list, rename, archive and restore | Creation and supporting metadata modification need to unify transaction, idempotence and source rules |
| [Thread parsing](../../../packages/daemon/src/features/channels/conversation-thread-resolution.ts) | Channel conversations can be selected by explicit thread | New sessions require an explicit independent surface classification |
| [Sidebar](../../../apps/web/src/features/navigation/SidebarNavigation.tsx) | There are entries for creating branches, sublists, switching and archiving | Requires channel container line, default session line and session status |
| [Context source](../../../packages/daemon/src/features/channels/context-processing/sources.ts) | The conversation source has been selected by categories such as root, branch, topic, etc. | All projectors, abstracts, and search paths need to cover independent conversations |
| [Thread Storage](../../../packages/core/src/storage/sqlite/ling-thread-store.ts) | `LingThread` saves title, status, archive and continuity; when not explicitly specified, `channel_discussion` defaults to `work` | The existing creation path cannot be directly regarded as new session semantics completed |
| [Continuity Migration](../../../packages/core/src/storage/sqlite/continuity-v2-legacy-import.ts) | History channel branches can be classified as `branch` and retain the imported lineage | Historical compatibility records must be distinguished from true forks from a certain round |
| [Sidebar Status Projection](../../../apps/web/src/app/sidebar-status-projections.ts) | Currently, operation, approval and unread are mainly aggregated by channel | The thread granularity needs to be increased, if the channel cannot be read, all read |
| [Full access scope](../../../apps/web/src/app/full-access-confirmation-scopes.ts) | The current channel identity uses channel/root or channel/branch | The target is unified to channel + canonical thread identity |

Read in [channel workspace test](../../../packages/daemon/test/channel-workspace.test.mjs)
Branch life cycle and history screening cases. The implementation uses the isolated `origin/main` workspace as the baseline, and the original workspace WIP is retained.
Source code behavior, automated verification, real interface and release package acceptance are recorded separately and do not replace each other.

## 3. Product model and naming

```text
Workspace
├── Normal conversation
└── Channel: Ling Development       Shared settings, directory, teammates, and resources
    ├── Default session             Original channel chat; history retained
    ├── Login troubleshooting       Independent conversation
    ├── Channel UI refinement       Independent conversation
    └── Release preparation         Independent conversation
```

| Concept | Name seen by users | Responsibilities |
| --- | --- | --- |
| `Channel` | Channels | Long-term collaboration containers, shared configurations, and channel-level rollups |
| Channel main thread | Default session | Continuous entry to the original main chat |
| `ChannelBranch` compatible record + `LingThread` | session | named conversation in channel; `LingThread` is session identity |
| Threads with real fork lineage | Sessions, showing the source of forks | Conversation continuation that preserves source turns and snapshots |
| `Topic` | Topic reply | Partial discussion under the message, stay in the conversation to which it belongs |
| Git branch/worktree | Git branch/worktree | Code versions are isolated from files and independent of session naming |

Related "Channel Branches" in the sidebar and channel settings are renamed "Session"; Git branches, running branches, teammate parallel branches and real
The fork operation retains their respective names and does not perform global string replacement.

### Shared vs. independent boundaries

| Content | Channel sharing | Session independent or source related |
| --- | --- | --- |
| Working directory, worktree binding | Held by channel | The first version does not save the execution directory |
| Default model, teammates, tools and running strategies | Held by the channel | The actual effective snapshot is still saved for each execution; the configuration is not copied |
| Brief, protocol, formal decisions, approved shared memory | Sharing according to original permissions and budget | Private chat and other conversation original history are not entered with the configuration |
| Message, Turn, context segment, scrolling summary | Do not merge into full channel history | Save and retrieve by canonical `threadId` |
| Drafts, attachment queue to be sent, scroll position, paging cursor | Not shared | Use workspace/channel/thread as key |
| Task, Run, Approval, Artifact, MediaJob | Channels can be viewed in summary | Along the real `threadId` / `turnId` / `runId` associated positioning |
| Full access confirmation, runtime approval | Retain original policy | Confirmation and decision-making only affect the original session and real execution object |
| Read position and execution tips | Channels can display summary | Each session is calculated separately |

Multiple sessions may still modify the same directory. Session isolation does not create file isolation; continue to respect channel concurrency budgets, path locks,
Approval and managed-worktree lifecycle. Switching sessions does not bypass write locks, nor does it automatically clean up or switch Git branches.

## 4. Core interactions

### 4.1 Channels and Sidebars

The channel row is responsible for expanding/collapsing the session list and providing "New Session" and "Channel Settings". "New session" is a core action that is always displayed and can be focused by the keyboard. It cannot be clicked by hovering the mouse. Click on the channel name to enter the last visited
Available sessions; enter the default session for the first time. The expand button only expands the currently selected session without changing it.
When the last session has been archived, lost, or does not belong to the channel, fall back to the default session and give a light prompt.

The list has the default session pinned at the top, and the rest sorted by most recent real conversation/execution activity in descending order, sorted by ID stable break at the same time.
Changing names, reads, state restoration, and maintenance writes should not push sessions with no new activity to the top.
Streaming tokens do not rearrange the sidebar literally; the sorting is refreshed after a new message is added to the session for the first time or new work activities are generated.
Aggregated pending and unread tips are still displayed after the channel is collapsed.

The last 10 named conversations are shown by default, with the remainder shown in a searchable, pageable list within the channel via "View All Conversations".
The list status clearly distinguishes between loading, empty, failed, and archived; existing content is retained and retry is supported in case of failure.

### 4.2 Create a new blank session

1. Click "New Conversation" next to the channel to open a new conversation draft for the channel. The default name is "New Conversation". There are no run or paid requests at this time.
2. The user can enter a name; leave it blank to generate a title using the first line of user text after the first message is successful, folding whitespace, up to 40 characters,
   "New Session" is retained when no text is available. Manual naming is no longer automatically overwritten; title generation does not call the model.
3. Before sending for the first time, create a persistent session idempotently and then send it through the existing Turn API. Retry creating the same key when response is lost.
4. The creation is successful but the sending fails: keep the session, drafts, attachments and errors, retry the same first message key, and do not create the session again.
5. Leaving without sending: As a local new session draft saved by channel, it can be restored next time by "New Session"; no empty database records will be created.

The header source is saved as `placeholder`, `first_message`, or `manual` in thread metadata. Autotitles only allow the
`placeholder` is updated atomically once; retains manual results when competing with manual renaming. The historical name has been migrated to `manual`.
Drafts inherit existing local storage policies; attachments save restoreable upload references. Local files that have not yet been uploaded are persisted across session switches
Memory reference, if it cannot be restored after refreshing, you will be prompted to reselect. Invalid attachments cannot be regarded as sent materials.

Before the first message of the persistent session is successful, the default permissions still need to be confirmed according to the effective scope; when the local draft identity is upgraded to the thread identity,
Only one-time confirmation migration of the same create request is allowed, no duplication of other session confirmations is allowed.
A new blank session has no history of parent turns, fork snapshots, or other sessions.

### 4.3 Switching and background running

- The title area displays "Channel Name/Session Name", and the channel settings are separated from the session menu.
- Save drafts and attachments by identity before switching; load the target session after switching, maintaining their respective scroll positions and paging boundaries.
- Switching will not stop the background run; the running prompt remains in the original session, and the results and unread prompts are written to the original session after completion.
- Streaming events are located by source workspace/channel/thread/turn/run. After A cuts to B, the delayed response of A must not be projected to B;
  The backend continues to save the result of A and re-reads the history when A is returned. The same channel/thread ID cannot be projected across workspaces.
- Send, stop, challenge, retry, edit, and approve operations capture the target identity at the time of click, and cannot re-read the currently selected item at the end of the asynchronous process.
- Stop only stops runs that are explicitly matched by the selected session; multiple runs inherit existing selections/queuing rules.
- Existing teammate collaboration, typed transcript, tool process, approval and product display capabilities are retained within the session.

### 4.4 Rename, archive and restore

The name of the new sessions interface requires 1-120 Unicode characters after removing the leading and trailing spaces. It can have the same name and is distinguished by thread ID.
The old records and old branches interfaces follow the original name restrictions and do not truncate historical names; the new interface displays long titles in abbreviated form so that you can view the full text.
Manual renaming synchronizes updated title sources with compatible records without changing the message, context, or real last activity time.

Named conversations are archived and hidden from the active list. They can be viewed and restored in the channel's "Archived Conversations"; restores retain the original ID and history.
If there is queued/running dispatch, unfinished execution or pending approval before archiving, clear conflicts will be returned and the user will handle them before archiving.
When archiving and sending are concurrent, the boundary ruling is checked in the same state. New Turn cannot be accepted after archiving; there is already a final state of dispatch
It is also not allowed to re-enter the queue through retry, and re-admission is allowed only after the original session is restored.

The first version of the default session does not provide separate archiving and deletion to avoid automatic reconstruction of the second default history entry by old root calls.
Its name can be modified, but the "default" identification remains unchanged. Archive the entire channel and continue to use the channel's existing life cycle rules; restore the channel
All subsessions that were originally archived separately cannot be restored.

The first version of the session menu provides renaming, and archive or restore by status. The historical branch is permanently deleted. The API retains the existing compatible behavior and is permanently deleted without adding new sessions.
Entry, nor package permanent deletion as archive. If it is open for deletion later, separate reference retention and auditing semantics need to be determined.

### 4.5 Interface wireframe and navigation

The picture below is a structural wireframe, representing the target interaction, not a screenshot of the running interface; buttons and state graphics use existing shared components.

```text
Sidebar                                   Main workspace
┌─────────────────────────────────┐      ┌──────────────────────────────────────────────┐
│ Channel                         │      │ Ling Development / Login troubleshooting     │
│                                 │      │                                  [Session menu]│
│ [Expand] Ling Development [+]   │      ├──────────────────────────────────────────────┤
│   Default session     default   │      │ Messages, tool activity, approvals, and      │
│ > Login troubleshooting running │      │ artifacts for the current session            │
│   Channel UI refinement unread  │      │                                              │
│   Release preparation approval 1│      ├──────────────────────────────────────────────┤
│   View all sessions             │      │ Current input and attachments          [Send]│
│                                 │      └──────────────────────────────────────────────┘
│ [Collapse] Customer Support [+] │
└─────────────────────────────────┘
```

The channel row maintains the container hierarchy: the expansion control, channel name, new session button, and channel menu hit independently and do not interact with each other.
trigger. The channel menu has channel settings, channel renaming and channel archiving; the session menu has operations for the current session.
The expand button uses `aria-expanded`, and the new button name is "New session in {channelName}".

Session lines are indented one level, showing the session name, optional "default" flag, and compact status; only the current session is fully selected for style.
The channel to which it belongs can retain weak level prompts. The title area displays two levels: channel and conversation. Long names are abbreviated and the full text is available.
The running status and unread status can be displayed at the same time; the status logo is not displayed when idle, and the timestamp, model, and working directory are not superimposed on the normal status.
Secondary actions such as renaming and archiving are placed in the session menu and are also accessible when the keyboard is focused.

In addition to the 10 named session previews, if the current session is not within the preview, a current session row is retained after the default session.
Deduplication by ID with preview. It does not squeeze out the last 10 items, nor does it modify the server-side sorting; avoid opening old sessions from the all list
The sidebar is missing its selection. Temporary new session drafts also retain only one row and display "Draft" and do not count towards the number of persistent sessions.

The new session main area uses the existing composer without popping up the required name dialog first:

```text
Ling Development / New session

Start a new session
This session uses the channel's settings and resources and has an independent history.

Session name (optional)  [Enter a name; leave blank to use the first message]

[ Enter a task to handle, or add an attachment…             ]
[Attachment]                                  [Send]
```

Drafts that have not yet been persisted do not display the archive or recovery menu, and the name is edited directly in the main area; after being persisted, both the title area and the sidebar are displayed.
Same set of session operations. The channel-level menu independently provides channel settings, channel renaming and channel archiving. These operations cannot be applied to
a subsession.

The name input uses a fixed label, and the placeholder only prompts the filling method. When the name exceeds 120 Unicode characters,
A prompt next to the field prevents sending; an empty name continues to allow the first message to be automatically named. The main area is the editing entrance for draft names; the side column is only
Display the synchronized name. "Creating session..." is displayed during creation and existing sending status is displayed during sending to prevent duplication
Submit but allow switching sessions. After the creation is successful, the temporary selection status, input, attachment and confirmation identity submitted for the same submission will be upgraded at once.
Confirmation and approval are still handled in accordance with Section 7. The original creation key is persisted before the creation request is issued; the name is locked when the request result is unknown.
Keep the original request content and try again with the same key to avoid idempotent conflicts after changing the name. Explicit validation failures allow correction
Name; unconfirmed creation requests are still recognized after restoring the app.

### 4.6 All sessions, archives and return paths

"View All Conversations" opens the shared dialog for the current channel, preserving the conversations, scrolls, and drafts behind it. This entrance only manages
Sessions in this channel do not open a full workspace search, nor do they change the channel configuration. The layout is fixed to:

```text
Ling Development / Sessions                         [Close]
[Search by session name                           ]
[Active] [Archived]                              [New session]
-----------------------------------------------------
Default session       default                  [Session menu]
Login troubleshooting           running        [Session menu]
Channel UI refinement            unread         [Session menu]
-----------------------------------------------------
                       [Load more]
```

The dialog box uses existing size tokens; search and filtering are fixed, and the results area scrolls independently. By default, 50 signatures are requested per page.
Sessions, appended via "load more", do not add infinite scroll. Toggle search or active/archive filters to return to first page; after closing
Opening it again shows active, empty searches by default. If refresh or page turning fails, the loaded list will be retained and retry will be provided in the list.

The default session is only displayed in the active list and matches the title search, and does not occupy the named paging position; the archive list does not repeat the default session.
After opening the session, close the Dialog and navigate to the session. When there is no change in the selected item, close the return trigger button; after selecting the session
Focus falls on the target session title. Click "New Session" to close Dialog and enter the same channel draft.

Archived sessions are allowed to be opened from the list and viewed read-only. The title area displays "Archived" and "Restore Session", and composer is replaced by
"This session can be resumed after recovery." Run, retry, and new send are not available; recovery continues with same ID and history after successful recovery.
Restoring from a list only updates the list without auto-navigation; restoring from a read-only session retains the current position and re-enables composer.

Archiving is a resumable operation and does not require a second confirmation. After successfully archiving the current session, navigate to the default session and display the revocable
"Session has been archived" prompt; Undo calls the same recovery operation, and provides the "View Archived Session" entry when it fails.
Archiving non-current sessions retains the current selection. If the request fails, the original list and session will be retained. If the activity conflicts, "View pending processing" will be provided.
Matter" does not automatically stop or approve the work. Archiving does not clear the session's local unsent drafts.

### 4.7 Interaction status and feedback

Running, unread, and lifecycle are three independent pieces of information. The sidebar only displays the running status that needs to be processed most; the details remain true
Domain status. The status priority follows Section 7.2, "Pending" will only appear as "Pending" if there is a specific approval.

| Status or situation | Interface presentation | Executable operations and recovery |
| --- | --- | --- |
| Only the default session | Display the default session directly without enlarging the empty state | Create a new session; the default session is sent normally |
| No matching results | "No matching sessions" | Clear search; do not replace with channel history |
| No archived records | "No archived sessions yet" | Switch back to active list |
| First load | Keep channel rows, sublist shows skeleton with "Loading session..." | Retry after failed load; do not fake default session |
| Failed to refresh or load more | Existing content is retained, and retry is displayed where the failure occurs | Retry the same page; old responses do not overwrite new filters |
| The creation result is unknown | "It has not been confirmed whether the session was created successfully" | Try again with the original key; keep the name and input |
| Created but failed to send the first message | Display persistent session and message sending errors | Retry the original session without creating the second session |
| queued / running | "queued" / "running", parallel unread if necessary | switchable; stop real running only for this session |
| waiting and there are pending approvals | "pending approvals {count}" | Open approval with source |
| waiting and no approval | "Waiting to continue" | View existing waiting reasons and continuation operations, and do not create an approval button |
| blocked / failed | "Blocked" / "Failed", the reason is within the session | Processed according to the operations provided by the original field; not equivalent to canceled |
| New results arrive in the background session | The original session is displayed as unread, and the channel it belongs to is summarized as a prompt | Open the original session to view; do not move to the current session |
| The current session is archived by other clients | Keep history, become read-only, and keep unsent input | Clear recovery before sending; do not change the sending target to the default session |
| Catalog to be repaired | "Some historical sessions need to be repaired", diagnostic collapse | Healthy sessions continue to be used; ambiguous targets prohibit new work |
| The channel has been archived | Original channel life cycle prompt, the session is read-only | Restore the channel first; retain the status of a separate archived session |

Field verification is placed next to the name input; creation, sending, and archiving failures are placed next to the corresponding object, and the content is not cleared when retrying.
Use Shared Toast for short-term success feedback, and use InlineFeedback for blocking information. Session lines are not removed before success is confirmed.
When the background switch is completed, the dialog box that interrupts the input will not pop up; the approval channel and session will always be displayed.
The error code, branch ID and migration details are placed in the diagnostic expansion area, and the default text explains the impact and available actions.

### 4.8 Keyboard, layout and visual constraints

Inherit [Ling Design System](../clients/ling-design-system.md) and the color, font size, spacing, menu, Dialog,
Selected state and animation. Use the existing Lucide icon; the text symbol in the wireframe is not used as the finished icon. Keep channels and conversations compact
Row layout without adding card levels; the operation hit area must at least comply with the existing 32px rule, and the touch uses the existing larger hit token.

- Use native buttons and list navigation; Tab to access Expand, Channel, New, Menu, Subsession, Enter/Space to activate.
  Missing arrow key protocol after not declaring tree role. The current session uses `aria-current=page`, and the icon action has the object name.
- Rename to expand a single input in the original line: Enter to save, Escape to abandon this edit, fail to retain the input; close the menu and
  Restore reasonable focus after Dialog. Status updates are read out in a non-interruptive manner, and run prompts are not read out token by token.
- The row position is maintained when keyboard focus, renaming or menu is opened, and the latest sorting is applied after closing to avoid the focus target jumping.
- Reuse existing sidebar collapse and drawer breakpoints. Close the navigation drawer after selecting a session on the narrow desktop; retain the session title first in the main area.
  Channel names can be abbreviated. 200% zoom and long Chinese and English titles must not obscure new, status, and menus.
- The entire conversation list, conversation text, and right panel each maintain their existing scroll boundaries; opening the table of contents does not scroll the transcript behind it.
  Light/dark themes and reduced-motion continue to use sharing rules. This acceptance covers Web/desktop, and the native mobile terminal will be accessed separately.

## 5. Data models and authoritative sources

### 5.1 Reuse existing continuity models

`sessionId` is always equal to canonical `LingThread.id`. Inherit existing `ChannelBranch` / `channel_branches`
Channel directory compatible record as a named session; does not add a second message table, second set of continuity, or independent mutable Session aggregation.
The default session projects the channel root directly without creating an additional branch to copy it. The default portal, old root API, send fallback, remote portal, and commit receipts all use the same canonical default resolver; historical archived roots cannot replace active default sessions due to newer updates.

Added `surfaceKind = "channel_session"` to the target, which only represents a standalone channel session starting from blank:

| object | surfaceKind | relationKind | lineage |
| --- | --- | --- | --- |
| Default session | `channel_root` | `root` | No parent thread |
| New independent session | `channel_session` | `root` | No parent, anchor or fork snapshot |
| Real forked session | `branch` | `branch` | Original parent thread/turn and fork snapshot |
| Historical named branches | Keep the real category after import | Keep the original value | Do not declare the imported placeholder relationship as a real fork |
| Topic reply | `topic` | `topic` | Message anchor in the original conversation |

The new surface will affect Contracts, Core, API Client, Daemon, Web and strict enumeration consumers, and must be delivered in the same
Update in the future; old clients should explicitly upgrade when encountering unrecognized types, and cannot silently return to root.
Keep the unique constraint of one active `channel_root` per channel without adding multiple roots to express multiple independent sessions.

`LingThread` is the authority associated with titles, archives, messages, and execution; compatible with `ChannelBranch.name/status`, which is the same transaction mirror.
Both new and old routes must go through the unified session service, and two sets of names/archive statuses are not allowed to be written separately.
The projection only includes named sessions explicitly registered with root; all `work`, tasks, and workflow threads for the channel are not listed as sessions.

Read-only abstracts are exported by [contracts](../../../packages/contracts/src/channel-sessions.ts):

```ts
interface ChannelSessionSummary {
  readonly id: string; // canonical LingThread.id
  readonly channelId: string;
  readonly legacyBranchId?: string;
  readonly title: string;
  readonly isDefault: boolean;
  readonly surfaceKind: "channel_root" | "channel_session" | "branch";
  readonly createdAt: string;
  readonly activityAt: string;
  readonly archivedAt?: string;
  readonly latestNotificationRevision: number;
  readonly pendingApprovalCount: number;
  readonly activeRunIds: readonly string[];
  readonly pendingApprovalIds: readonly string[];
  readonly runtimeState: "idle" | "queued" | "running" | "waiting" | "blocked" | "failed";
}
```

History `work` Records enter this summary only after they have been conclusively classified in Section 9; records that cannot be determined are reported as diagnostic, and the source is not guessed.
Summary and channel summary are both read models and cannot carry execution state machines or approval decisions. `activeRunIds` and `pendingApprovalIds` are fully calculated and deduplicated by the server along the persistence source for UI positioning and execution/approval; they do not depend on the currently loaded message page. `activeRunIds` only contains active Runs that are still physically executed. The yielded waiting state is represented by workflow/thread/work unit. Runs can be stopped without impersonation. The actual stop and approval will still be done by the original domain interface to review the object status and permissions.
`unread` is generated by the client after comparing the summary notification water level with the local read water level. It is not assumed by the server that all clients have read it.

Running metrics are attributed to the selected session according to the persistence source; named sessions are counted independently with real forks, and topics/workflows are associated with legal sources.
No guesswork is given to attribution of corrupt, conflicting or looping sources. The default root retains compatible aggregates with unregistered legacy work; the enumeration reaches
At 500, keep the selected sessions and explicitly return partial, without treating the cutoff as a full count.

### 5.2 Atomicity and idempotence

Creating a session completes channel status review, creation of request idempotent records, threads and compatible directory records in one transaction.
Create a key that is unique according to workspace/channel/operation. The same input as the key will return the original session, and different input will return conflicts.
Idempotent records only save the request summary and result ID, but do not save a set of Session status; they do not call the message-level idempotent table.
Channel archiving and session creation must pass the same transaction check boundary.

Name and archive synchronization, pre-archive activity checks are also performed through Unified Services transactions. generic thread PATCH, compatible with branch
Both PATCH and recovery paths call the same operation to avoid bypassing image and life cycle rules from other entrances.
Permanently deleting old directory records preserves deletion semantics and existing archive threads; digests cannot rediscover legacy threads as active sessions.

Default sessions are prepared on channel creation/migration. List GET does not create threads and does not perform silent repair; historical missing mappings are represented by
Migrate or explicitly fix command processing, giving a diagnosable status on failure, unable to make new history on read.
Title source, notification water level and real activity time are stored in `ling_threads.session_title_source`,
`session_notification_revision`, `session_activity_at`; these are thread projection fields, not the second set of session states.

## 6. Context, memory and execution attribution

The default model input of a session is: valid workspace/channel instructions + authorized channel sharing data + current thread's
Thread core, activity segment, message and clearly related work evidence. Preserve existing budget, sensitivity, source, and visibility filtering.

Messages, summarization, compression, task continuation, context inspect/correction and error recovery must be restricted per thread:

- The original messages, compressed summaries, and private teammate memories of other conversations will not be automatically entered due to the same channel.
- Channel official briefs, decisions, and approved shared memory are shared according to existing governance; session content will not be archived or completed
  Automatically promoted to shared knowledge. A clear distinction is made between shared material and original history, with traceable source citations.
- The topic belongs to the conversation it belongs to and does not appear independently in the channel conversation list.
- When using existing citation capabilities, original text access qualifications are still checked; the first version does not add cross-session citation selectors or full historical search injection.
- Boundary snapshots are read only after a real fork; the fork helper cannot be used to create a new blank session.

Task, Run, Approval, Workflow, Artifact and MediaJob continue to be managed by their respective domain storage. newly generated objects
The source association is saved through the current Turn/Run; the session page is filtered along the persistent reference, and the channel page is aggregated.
The execution thread of Run may be an independent work thread. The ownership judgment needs to be along `sourceTurnId` / `sourceMessageId` to return to the original session. It cannot only compare `run.threadId`. Before the Workflow creates a Run, it has been attributed to the original session through the source Turn/Message in the metadata; its preflight approval, queuing, and unfinished steps are also included in the session status and archive blocking. Execution is refused when the source is corrupted, cross-channel or conflicts with each other, and the most recent session cannot be returned.

The history object of the thread that cannot be located remains in the channel-level working view and is not assigned according to the "recently selected session". Only explicitly compatible unsourced legacy entries resolve to the default root. Plan Mode checks also select conversations along the same source and do not read any threads that were recently updated by that channel.
When a work object involves multiple sessions, there is still only one object ID. Other sessions are displayed through explicit references, and the count is deduplicated by ID.

Creating a new session does not start the agent process. The operation inherits the existing coordinator, attempt fence, concurrency limits and locks.
Resume Run, delayed callbacks and TerminalReport must return to the original thread and are not affected by the current UI navigation.

## 7. Approval, unread and client identity

### 7.1 Confirmation and Approval

Target full-access scope uses workspace + actual execution path + channel ID + canonical thread ID +
Existing policy revision. New sessions are acknowledged individually; return to the same session that has been acknowledged and reused when both path and policy are valid.
Channel defaults only provide presets and do not grant cross-session confirmations; the first version does not expand the existing applicable surface of "active selection and confirmation".

Old branch/root scopes will not be converted to thread scopes in batches; reconfirm when needed for the first time after upgrade. Create a new draft in memory and add it to the already created
The same confirmation handover of thread must bind the creation key and target. If persistence fails, confirm again.
Pending approvals are processed as true source objects; after switching to B and opening the approval of A, the source should be displayed and navigated to A or in the
Dialog decision-making, A's approval and confirmation cannot be written into B.

### 7.2 Unread and aggregate status

The first version follows the local read storage method of Web/desktop and expands the key to workspace/channel/thread; it is not included in this function.
Introducing read synchronization across devices. Existing remote-access read-state stores are not considered to have support for this product's thread read protocol.
The server maintains a monotonic `latestNotificationRevision` per thread as a notification projection water level, and the client saves
`readThroughNotificationRevision`. The new visible assistant reply and its final result advance the water level, the tool token increment,
Replaying the same state and maintenance writes are not advanced. The projection must be idempotent and not a second session history.
Notification projection only includes channel replies visible to the requester, operator/agent_private content does not enter the normal channel unread.
The canonical Item sequence continues to be responsible for the historical order; the maximum Item sequence alone cannot be used to judge unread, because the existing
The streaming Item may be completed after the user switches away. Notification water level covers subsequent state changes of the same Item.

The visible results of the topic update the activity time and notification water level of the topic and the belonging session at the same time; only along the same workspace/channel
Tracing up the parent edge of topic, it stops when it encounters a real fork. Migrate `181` to replace the notification trigger for the library that has `179/180` installed,
Old messages are not replayed or the water level is cleared; private, superseded, and cross-origin sources continue to be excluded.

Only advance read when the session is visible, the window is focused and the content is actually displayed to the corresponding position; opening A does not clear B, and closing the channel does not clear it
subsession. Only tool streaming increments do not generate unread tokens one by one; new visible assistant replies or results trigger unreads.
The original channel-level seen time is not spread to each sub-session; the switched version is loaded for the first time to establish a local baseline based on the server's existing historical water level.
Subsequently added activities are counted by thread to avoid turning all old history into new messages.

Channel summary is deduplicated by object ID: the number of pending approvals is summed, and unread is the unread of any active session. The operational status priority is
waiting > failed/blocked > running/queued > idle; paused/archived is the unique life cycle identifier of the channel.
The end of one session cannot overwrite the state of another that is still running or waiting.
The server's run/approval summary covers all registration sessions and does not rely on the 10 previews in the current sidebar; the client prompts for changes on the server
Pull the corresponding session notification water level, and unloaded pages cannot be regarded as all read. Server-side sourced approvals are counted by accessible objects.
Reconnect and use persistent event cursors to make up for changes; when the cursor expires, the paging reconciliation summary water level cannot only rely on online notifications.

### 7.3 Navigation, caching and events

Navigation targets use `(workspace, channelId, threadId)`; branch IDs are only used for legacy link resolution and compatible directory operations.
Draft, pending send, pagination, stream store, errors and request cancellation are each partitioned by this identity.
Authoritative refresh replaces the original serial number window returned by the server, retaining only the old pages that have been loaded outside the window; hidden by supersession
Messages, tool procedures, and associated media must not reappear due to cache merging.
The loading response also needs to match the request generation; late A responses must not overwrite B.

Keep the existing URL/navigation serialization form, only add explicit thread targets, and do not fake the existing path format in the design.
Old channel links resolve to the default session, old branch links resolve to the same history thread via compatibility mapping; invalid targets are given
Clarify the error or fall back with a prompt, and do not silently change the sending target to the default session.
The new draft is a temporary identity; the local state is migrated once after binding the thread, and the keys of other drafts cannot be reused.

## 8. API and Compatibility

The following table defines the target contract of sessions facade; the corresponding source code has been implemented, and the completion status is subject to the implementation plan.
All requests continue to require existing `cwd` workspace location and access checks.

| Operation | Target Interface | Semantics |
| --- | --- | --- |
| List | `GET /channels/:channelId/sessions` | Returns the default session and registered named session summary; the named part is stably paginated according to activityAt/ID |
| Create | `POST /channels/:channelId/sessions` | `{ title?, idempotencyKey }` Create a blank independent session, do not fork or run |
| Details | `GET /channels/:channelId/sessions/:threadId` | Verify channel ownership; return the same summary identity |
| Rename | `PATCH /channels/:channelId/sessions/:threadId` | `{ title }`; Update canonical title and compatible image |
| ARCHIVE/RESTORE | SAME PATCH | `{ archived: true/false }`; obey lifecycle and activity conflict rules |
| Explicitly repair empty history directories | `POST /channels/:channelId/branches/:branchId/repair` | Only repair unambiguous empty directories, retain directory ID; not executed in GET |

List response contains `defaultSession`, named `sessions`, full active session lightweight `notificationWatermarks`
and optional `nextCursor`. The water level collection is not affected by the current paging and title filtering and is used for local unread reconciliation; it does not contain the message body.
`archived=true` only filters signed names
Archive session; default returns alone and does not occupy the paging position repeatedly. Cursor binds filter conditions and sort boundaries by thread ID
Deduplication; new activities during the period can be explicitly refreshed back to the first page, and transaction snapshots spanning multiple pages are not pursued.
`unread` is a client-derived field and the list provides notification revisions; the channel run/approval total is provided by an aggregation covering the full volume of sessions.
The first page search is only by title, filtering within the channel and then paging; query errors are not allowed to fall back to all channel messages.
Creation returns 201, idempotent replay returns 200; ownership incompatibility or non-existence returns 404, illegal input returns 400; archive conflicts,
Channel is not writable or idempotent key input mismatch returns 409 with a distinguishable reason.

Message paging and sending reuse existing `/channels/:id/items`, `/turns`, `/turns/stream`, unified explicit transmission
`surface: { kind: "thread", threadId }`;Does not add a second set of messages or Run API.
Based on the returned thread ID. Default sessions also use explicit threads; the old `channel_root` surface remains compatible with parsing.

The old `/branches` interface is retained in the first version: the new and old write paths call the same service; the old branch ID and rootThreadId remain unchanged.
The old POST creates a blank named session with new semantics, and the response continues to retain the branch structure; the new client uses the sessions API.
The old POST only guarantees transaction consistency when there is no key created, and implements idempotent semantics when there is a key. It does not claim that retrying without a key can eliminate duplication.
Both removal of compatibility behavior and strict enumeration of clients' upgrade boundaries require regression verification.

## 9. Historical data and upgrades

The design supplement does not run migrations or edit user databases. The migration implementation is verified in the temporary test library, and the following joint acceptance needs to be completed:

1. The original `channel_root` ID, Item, Turn, Run and order are left intact, only projected as the default session.
2. Historical named branches with valid rootThreadId retain directory ID, thread ID, name, archive and lineage; for the first time, existing
   Branch names are synchronized to canonical titles, resolving two titles that may be left behind by old rename paths.
3. The import record of `surfaceKind=branch` retains the original lineage, and will only be displayed if it has verifiable source Turn and snapshot.
   "Fork from some round"; do not rewrite import relationships to disguise blank creation or real forks.
4. The `work` type thread that the old directory clearly points to, if there is no parent/anchor/fork lineage, no task and other owners,
   Certainty is classified as `channel_session`; evidence of a valid fork is classified as branch. Mixed owner, cross-channel
   Records with a rootThreadId, a missing target, or a thread occupied by multiple directories are listed as diagnostics and prevent the affected session from writing.
5. An empty directory with missing rootThreadId and no associated history can have an empty session allocated in an explicit repair transaction; it has history but cannot be unique
   Retain the original data and require repair when associating, no guessing, automatic merging or discarding of history.
6. Each named session has a unique directory-to-thread association; the default root must not be registered as a named session. Before adding a new check/index
   Detect bad data first; migrate idempotently and restart, and roll back if exception occurs.
7. Work threads of ordinary conversations, private messages, automation and directory-free registration will not be moved to the channel conversation list.
8. After the upgrade, the number, identity, reference and archiving scope of historical messages remain unchanged; the repair only adjusts the provable directory mapping and classification.

Migrations remain repeatable and atomic, and the original database backup continues to be used if an upgrade fails. Old binaries are not guaranteed to be able to read new surfaces
Enumeration; when downgrading, you must close the new version and restore the backup before the upgrade. The old version cannot directly write to the upgraded library.
If it is delivered in batches according to feature gate, the new surface will not be written before it is opened. You cannot just hide the UI and claim that it can be downgraded safely.

The current Core implementation assigns the migration number `179`, and uses SQLite consistent backup to the history database before writing it.
`<databasePath>.pre-channel-sessions-v179.backup`, does not overwrite existing backups. Integrated `177` permission migration of main branch
and `178` Runner ID migration; the migration number is the branch allocation value before merging
It is necessary to check whether the latest main branch is occupied; if there is a conflict, the code, testing and backup naming should be adjusted uniformly before release.
Existing backups do not automatically represent the current upgrade point. When rolling back, you need to verify the backup source and applicable version. Restoring a backup will return you to the backup time.
New content after the upgrade needs to be saved separately, and we cannot promise that it will be downgraded directly without loss.
Explicit repair uses `repairChannelSessionDirectory(channelId, branchId, now)`, only automatic repair is provable
Safe empty directory with no history association; other exceptions retain diagnostics and cannot override history repair via GET or new session.

## 10. Implement boundaries and acceptance

Web continues to use the unified channel transcript/composer; new session navigation and life cycle domain are added to avoid continuing all logic
Stack into `AppShell` or `WorkspaceClientView`. Daemon adds a thin facade, and the unified service has transactions, directory mapping and
Permission verification; the existing modules are still responsible for the underlying timeline, context projector, scheduling and approval.

| Acceptance Scenario | Pass Conditions |
| --- | --- |
| Same channel A/B new session | Two canonical threads; history, summary, context checking and input do not mix with each other |
| Blank creation and fork | Blank has no parent round/snapshot; real fork retains the source; historical import does not falsely report forks |
| Creation response is lost, double-click and send failure | Reuse the creation key and the first Turn key; only create one session, no drafts are lost |
| During the streaming process, A switches to B | A continues to run in the background, but B has no A message, error, stop target or approval confirmation |
| Session life cycle | Rename the two entries consistent; archive activity conflicts are clear; restore the same ID; the default session remains reachable |
| Historical data and old API | The original root/branch ID, historical quantity, references and archives remain unchanged; GET has no implicit repair write |
| Task/Approval/Product | Source can be located; independent work thread Run and workflow approval without Run are still returned to the original session; cross-session references are not repeatedly counted |
| Permissions and concurrency | The new session does not inherit another session's confirmation; writing to the same directory is subject to the original lock; policy changes invalidate the confirmation |
| Unread and channel summary | Read A but not B; complete A without overwriting B and run; restart without marking all old history as new messages |
| UI and recovery | The keyboard can be expanded/switched/named; the list can be paged; refresh, disconnect and reconnect and restart to maintain identity |
| Sidebar and all conversations | The current conversation can still be located outside the preview; search/archive filtering is stable; content and focus are retained when page turning fails |
| Draft and read-only archive | Draft does not create empty records; archive retains local input; read-only view, restore, archive current item and undo all have return paths |
| Status and visual | Running and unread can be distinguished side by side; waiting has clear approval copy; light/dark, long title, 200% zoom and keyboard process pass |

Code testing, real web/desktop processes and packaged acceptance are documented separately and cannot replace each other.
See [Implementation Plan](plans/channel-sessions-implementation-plan.md) for phased work and exit conditions.

## 11. Identified trade-offs

- Add an independent session surface in exchange for a clear distinction between "blank creation" and fork; strict enumeration consumers need to be updated at the same time when delivering.
- Reserve `ChannelBranch` for storage compatibility and reduce historical relocation; the price is internal temporary storage of old names and constrain the mirroring through a single service.
- The default session first version is permanent, retaining the old root access convention; other named sessions provide independent archiving.
- The first version shares channel configurations and directories, maintaining existing scheduling boundaries; independent worktrees by sessions are not implemented in this extension.
- The first read version is only persisted locally on Web/desktop; cross-device synchronization requires subsequent separate protocol design.

This design has no pending product items that block implementation. This article defines the target behavior and does not grant execution permissions; the core session link already exists
Implementation differences and unaccepted items of source code and related regressions, supplementary interactions are documented by the implementation plan. Source code, automation, real desktop operation, PR, merge and official release are recorded according to real progress.
