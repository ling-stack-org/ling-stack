# Sessions with Composer

Status: active UI2 component contract
Owner: conversation UI packages
Last verified: 2026-10-28 (The shared appearance is synchronized with the reading surface; business terms retain the original owner)
Code anchors: `packages/conversation-ui-core/src/`, `packages/conversation-ui-react/src/`
Test anchors: `packages/conversation-ui-core/test/`, `packages/conversation-ui-react/test/`

The conversation component is responsible for the message structure, input area and accessible interaction shared across channels, ordinary conversations and teammate private chats. It does not own domain requests,
Permission policies, model selection or persistence.

## Messages

- User message color and rounded corner consumption `--ling-message-own-bg` / `--ling-message-radius`; reference and code consumption shared parameters. The feed, timeline and alignment track are transparent; the AI text in the scene background uses a read protection surface, hover does not change the text background, and reconstruction of the central floor that runs through the message area is prohibited.
- Warning, blocking, approval, and run cards continuously display their own status surface and cannot rely on hover.
- The avatar and body text are aligned along the top baseline; normal messages and card messages for the same character use the same geometry.
- Message actions appear on line hover, line focus-within, or button keyboard focus, and do not illuminate the entire AI message.
- raw tool payload, route, internal ID, and duplicate "received" receipts do not enter the default transcript.
- The AI text is unified to 15px, 550 and strong text color; Pending only allows the spinner to use gray, and the text does not jump before and after confirmation.
- 13px Spinner uses a uniform 5px top line offset; icons must not be corrected by vertically centering the entire body of text.
- Ordinary text replies do not generate WorkCell; tools, approvals, changes, products, risks and failures only enter the run card.

## Composer

- The Composer default and focus appearance of the home page, normal conversation, channel, and teammate private chat are uniquely owned by `conversation-ui-react/styles/composer/` and read `--ling-composer-*`. The page is only responsible for layout and business slots, and cannot write rounded corners, shadows or independent dark overlays; the new session module is accessed according to [Component Theme Contract](../../component-theme-presentation.md).
- Input, attachment, send, stop, permission, and model blocking use stable areas; blank placeholders must not obscure the transcript.
- The sent queued guide is consumed immediately when sending; the queue does not wait for the Agent reply to be completed before being removed.
- Ordinary messages and channel guidance enter the same user message semantics, and no special tags are added.
- Use the sharing status bar above Composer when models or permissions are missing; blocking does not clear the draft.
- Send, stop, and attach operations have stable sizes, with internal scrolling after input growth reaches a cap.
- Pictures, files, links and file references multiplex an attachment bar and keep it in a single line; when the width is exceeded, the interior of the attachment bar scrolls horizontally and cannot be wrapped to support the height of Composer.
- The pasted files are uniformly taken over by the shared input component, and the clipboard `files` and file type `items` are recognized at the same time, and the same attachment upload link as the selection/drag is entered; the text uses `plaintext-only`, and the clipboard HTML or original image nodes are not allowed to enter the input area. The three session surfaces render the same thumbnail attachment bar uniformly.
- Channel normal replies use the standard `RunSession` bootstrap, but do not display the "to whom" selector should be bootstrapped. The target is only determined by the existing message routing of the daemon: no `@` is handed over to the Ling Agent, a single `@` is handed over to the corresponding teammate, and multiple `@` is handed over to the Ling Agent for coordination without concurrent fanout; the Web does not submit additional target selection values.
- Channels have only one active reply lane. As long as any Agent has not completed the reply, all non-empty inputs will enter the same FIFO thereafter, and the target parsed by `@` will be retained in the boot; the second reply cannot be started even if the target Agent is idle. Message text must not trigger an interrupt; an empty input stops the currently only active reply.
- Multiple guidance messages can be sent continuously during the same reply period. Each submission uses an independent request identity and only clears its own input snapshot; when the previous request has not yet returned, the latter one must also enter the same FIFO of the daemon and cannot be swallowed or overwritten due to network sending status.
- Any active reply must not have a large "running" card or empty panel populated above Composer. Queued intervention is only displayed once in the compact boot queue; its source message does not enter transcript until it is the turn to execute, and is moved from the queue into the ordinary user message flow after entering `starting_continuation`.
- The latter submission must directly enter the boot queue in the first frame, and cannot wait for the asynchronous Run to be refreshed before moving the ordinary message bubble into the queue. The daemon sets a read barrier between the message falling into the library and the dispatched belonging library. Any channel refresh must not briefly expose this queued message.
- When `runs` and `workUnits` are refreshed in batches, Runs that have not yet resolved the WorkUnit ownership will not enter the default message flow; after the ownership data arrives, it will be determined according to the visible work rules whether to display it, and the "processed Ns" completion card will be prohibited from flashing in a single frame.
- Technical summaries such as "Open Run", model supplier, and approval quantity do not occupy the normal boot interface; only approval, model blocking, or other exceptions that require user processing can display the shared status bar.
- After the boot creation is successful, no successful Toast is displayed, and "Run Now" is not allowed to cross the prequeue; editing or deletion only affects queue items that have not yet been started. Operation details continue to be taken over by the details on the right.
- The initial message is only locked to the server to confirm the message and is permanently associated with the reply; only the message that actually owns the free channel lane and is preparing the first reply is sent `reply_pending`. After discovering the activity reply, return directly to `followup_queued` without flashing the thinking state first. If the message fails before confirmation, the draft will be restored. If it fails after confirmation, the original message will not be restored to avoid repeated sending.
- When the first channel reply is still in the process of material parsing and routing and is not associated with a real run, the daemon holds the short reply lane according to the workspace and channel; all subsequent targets wait for the same real run to be associated before entering the existing `queue_followup`. Queue payload persistence specification target; instead of `@` fixed to `ling_agent`, the author type `ai-teammate` cannot be used as the executor ID. This lane does not save message content, does not form a new queue, and is not used as a basis for restart and recovery.
- The channel activity event only displays the loading status when it is empty for the first time; the background refresh after there is content remains silent, and "Loading activity event" must not flash repeatedly.

## Accessibility

Message operations, attachments, and permission controls are all keyboard-accessible; streaming updates avoid repeated broadcasts of full text, and stops and retries provide clear names.
