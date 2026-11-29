# Channels, normal conversations and private chats with AI teammates

Status: active UI2 product contract
Owner: conversation product surfaces
Last verified: 2026-08-05
Code anchors: `packages/conversation-ui-react/src/`, `apps/web/src/features/workspace/`, `apps/web/src/features/teammates/`
Test anchors: `apps/web/e2e/ui2-normal-conversation.spec.ts`, `apps/web/e2e/ui2-channel-feed-composer.spec.ts`, `apps/web/e2e/ui2-teammate-conversation-feed-composer.spec.ts`

## Scope

The three session surfaces share Header, Message Feed, Composer, Permission Control, Search, Right Dock, and Run Feedback. business model,
Membership and routing remain domain-specific; shared vision must not confuse the model semantics of the three.

Use the [Conversation Model Binding Contract](../../../conversation/plans/conversation-model-binding-and-creation-validation.md) for model creation, default values, and deletion validation.

## Surface Differences

| Surface | Identity | Model | Settings |
|---|---|---|---|
| Normal conversation | Built-in Ling Agent | Ling Agent model of the current conversation | Enter from the menu in the upper left corner, use the same setting shell as private chat |
| Channel | Channel + Members | Channel saves its own "Ling Agent Model"; members use their own models | Upper left corner menu; member models are not overwritten in batches within the channel |
| Teammate private chat | Current teammate | Teammate fixed model or explicitly inherited workspace default | Upper left corner menu, providing renaming, setting and opening context |

- The same productized status bar is used above Composer when the model is not configured; it does not persist when there is a runnable model.
- New channels and teammates must submit runnable models. The default model is only responsible for preselection and does not override explicit selection of existing objects.
- When the current object actively selects "Full Access", the action itself can constitute confirmation of the current session; the confirmation rules when inheriting the workspace default are:
Security contract decisions. Channels, ordinary conversations and private chats only display authoritative results and do not build their own permission state machines.

## Header And Feed

- Header only resides in operations such as identity, necessary navigation, and search/details; models, memories, and attachments are hidden when they are normal or 0.
- User avatars in channels and private chats use user configuration, and system defaults are used when missing; teammates use their own avatars.
- Ordinary conversations do not display user or Ling Agent avatars; the avatar display of each session is determined by the shared Surface Policy, and the page CSS must not hide the identity or redefine the message semantics independently.
- User messages use stable light gray bubbles; AI normal replies are transparent and borderless; status cards continue to display their own background and borders.
- The avatar is aligned at the top with the normal text and card text. The message operation only appears during hover/focus, and the text does not change color due to hover.
- Queue leads are removed from the queue immediately after they are sent and enter the feed as normal user messages; the special "Queue leads" label is not displayed.
- Agent receipts such as "Received" and "Silently Received" without information are not rendered.
- The AI text shall use 15px, 550 and strong text color uniformly from the first "Thinking" frame; the font size shall not jump or change color after confirmation by the server.
- When the user stays at the bottom, the channel streaming text continues to follow; after the user actively scrolls up, the reading position is maintained and "Back to Latest" is displayed.
- Optimistic sends, server-side acknowledgments, and reply starts retain the same virtual rendering identity; channel tail spacing is solely responsible for the virtual list `paddingEnd`.
- Ordinary success chats do not display running cards such as "Processing" and "Check 1 Passed"; only Tool, Approval, File/Product, Risk, Failure or Pending status displays WorkCell.
- Leave at least 38px between the last visible message in the channel and the Composer.

## Composer And Permissions

- Composer doesn't use large white spaces for attachments, permissions, or tooltip areas; it takes up space only when real state appears.
- To-be-sent images, files, links, and file references maintain a single-line horizontal attachment bar that scrolls internally when exceeding the width, without compressing the feed or causing the page to overflow horizontally.
- Send, stop, attachment, permission and model blocking use stable dimensions. Internal scrolling after the input exceeds the limit without blocking the last message.
- Block and retain drafts; create user messages immediately after sending successfully, and update the local queue without waiting for the Agent to complete.
- Ordinary conversations, channels and private chats use the same model to block the status bar; the buttons only change the configuration entry of their respective fields and do not change the model ownership.
- Warnings, approvals, and security confirmations are placed close to Composer or specific run objects, and raw error/route/request IDs are collapsed by default.
- Ordinary channel replies are executed through real `RunSession`, `channel_ai_reply` WorkUnit is only used as a supervisory projection; activity guidance reuses existing `RunIntervention`, stop, queue and continue semantics. The channel only allows one active reply, and does not display "who to direct to"; all subsequent messages enter the channel FIFO, and when it is the turn, the corresponding Agent is started according to the `@` target in the message.
- The final body is still displayed when the model returns only the final message without the streaming delta; a localized error that can be retried or switched to the model is displayed when both are empty.
- The Provider check will only pass if the displayable text is parsed; reasoning-only or empty structure returns `empty_response`, and the reasoning content cannot be used as the text.

## Channel Workspace

- Channels can have message search, summary, Terminal, Right Dock, and workspace tools, but the expanded states are independent of each other.
- Right Dock aggregates the current real capabilities of Review, Evidence, Files, Context, etc.; the width of the Dock is adjustable, and the page itself does not scroll.
- The Terminal is an explicitly opened bottom workspace that doesn't squeeze the feed with a permanent white placeholder.
- The Ling Agent is the visible narrator of the channel; Observers or background coordination states may not forge ordinary member messages.

## Private Chat Details

- Private chat settings use the same shell, title level, and form density as the channel, and the setting entry is not lost because the model has been configured.
- By default, the settings only retain information, models, channels, skills, and tools and permissions when you have real advanced capabilities.
- Empty pages for tasks, dynamics, independent memory, independent dangerous operations, and no-operation MCP will not enter the default tab.
- The context opens the Right Dock directly from the menu in the upper left corner; the memory summary belongs to the details and does not create a permanent Header label.

## Acceptance

Covers long messages, streaming output, attachments, missing models, permission confirmation, approval, queue sending, Right Dock, Terminal,
Light/Dark, Keyboard, Esc, `1440x960` and `1280x800`, and make sure console/pageerror is empty.
