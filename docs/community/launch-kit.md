# Ling Stack first launch and first batch of user verification materials

This material is available for review, copying, and distribution by the maintainer. It does not mean that the post has been published, the user has been invited, or the demo has been accepted.
Posts containing links to new documents will be published after they are merged into the default branch; videos, screenshots and user feedback will only be added after they are actually obtained.

## One sentence introduction

**Ling Stack is a local AI collaboration workbench: organize AI teammates working on different models on the same project, and view conversations, tool activity, approvals, and results in one place.**

The first release is aimed at developers who already have experience using model APIs and are willing to run from source code. Show off a small task first, without making Media Generation, Office or Computer Use required for the first pass.

## Release caliber

- It is currently **source-first Alpha** licensed by MIT, and the default trial path is to start the Web UI, daemon and CLI from the source code.
- The model is configured by the user, and the API key and model fee come from their own provider account; model checking will also contact the provider, which may incur fees.
- Workspace state, conversation history, and run evidence are saved locally; requests and their context are sent to the model or tool provider of the user's choice. Don't call it "completely offline" or "all data stays on the machine."
- Tool and file permissions are not automatically granted by a teammate's role or skill. Tool availability depends on configuration, workspace permissions, and platform readiness.
- The desktop installation package is a development preview. There are still independent acceptance thresholds for stable signed installation packages, official production releases, and some native integrations.
- Promotional materials cannot promote partial success of a provider, platform, or tool as full support; they do not promise unattended completion of any task.

Caliber sources: [README](../../README.md), [Getting Started Guide](../getting-started.md), [Support Scope](../../SUPPORT.md), [Implementation Status](../design/governance/implementation-status.md) and [Desktop Development Kit Description](../release/development-packages.md).

## Promotional picture

- [README banner](../assets/ling-stack-banner.jpg) (1600 × 540).
- [Partner Character Concept Art](../assets/ling-stack-companion-banner.jpg) (1600 × 540), showing the intelligent companion Yui alone.
- [Yui character design template](../design/assets/yui-character-design-template.png), used for subsequent partner visual design.
- [English sharing picture](../assets/ling-stack-share-en.jpg) (1280 × 640), suitable for GitHub Social Preview or English community matching.
- [Chinese sharing picture](../assets/ling-stack-share-zh-CN.jpg) (1280 × 640), can be used with the Chinese first draft below.
- Project review intro diagram uses a real web interface and pre-built example dialogues. [English version](../assets/ling-project-review-en.jpg) · [Chinese version](../assets/ling-project-review-zh-CN.jpg)
- The cross-device roadmap takes vehicle-machine joint debugging as an example. The computer initiates the connection check and the mobile phone confirms the test. [Concept map](../assets/ling-device-roadmap.jpg) · [Implementation and actual machine acceptance plan](../design/integrations/plans/ling-device-support-platform-implementation-plan.md)

## V2EX first release

**Title:** I open sourced Ling Stack: Organizing AI teammates of different models in a local project

I built a local AI collaborative workbench, Ling Stack, which was recently open sourced, MIT licensed, and currently in Alpha.

The problem you want to solve is more specific: when using several models to handle the same project, task descriptions, respective responses, tool operations, and results are easily scattered in different windows. Ling puts them into the project channel, or you can start with a normal model conversation.

Currently, you can configure models and allowed tools for teammates, propose tasks in the channel, and then centrally view participant responses, tool activities, approval requests, products, and final reports. The interface supports Chinese and English.

It is recommended to do a small task for the first trial: let two teammates check the requirements boundaries and acceptance conditions of a project description, and then check whether the Ling Agent summary is useful. Here are the [Project Document Review Steps](https://github.com/ling-stack-org/ling-stack/blob/main/docs/community/first-project-review.md). You are welcome to follow them, and you are also welcome to point out which step did not pass.

Let me first explain the usage boundaries: Currently, the Web UI + local daemon + CLI is started from the source code by default, which requires Git, Node.js 22.22.1+, Corepack and pnpm 10, Rust 1.89+ and Cargo, as well as its own model API key. The cost is borne by your own provider account. Workspace state and history are kept locally, but requests and their context are sent to the model or tool provider of your choice. The desktop package is still in development preview.

I hope to try it out first with some developers who are using multiple models or agents. I want to know two things most: at which step the first task got stuck, and whether this channel is more convenient than the way you work now. If you encounter problems, you can report them through the repository's Issue form; please do not upload keys and private project data.

Repository: [ling-stack-org/ling-stack](https://github.com/ling-stack-org/ling-stack). If this direction is useful to you, welcome to star for follow-up.

## Juejin first-release draft

**Title:** Open Source Ling Stack: Putting AI teammates of different models into the same project

### Why do this project

When working on a project with multiple models, in addition to obtaining answers, you also need to preserve the context of the task, compare differing opinions, check tool operation, and collect final results. If there are too many chat windows, this information will be scattered.

Ling Stack attempts to put this work process into a local workbench. You can start with a normal conversation, or you can create a project channel, configure models and tools for AI teammates, and then collaborate on the same task.

### Experience a small task in the first round

I narrowed the first round of experience to project document review: using a project description without private data, let two teammates check the requirement boundaries and acceptance conditions respectively. Finally, look at the comments, run details, and Ling Agent summaries in the channel to determine whether they answer the original question.

The complete steps are in [Project Document Review Guide](https://github.com/ling-stack-org/ling-stack/blob/main/docs/community/first-project-review.md). This is a pilot process for you to reproduce and provide feedback; model output will vary based on provider, model, and prompt words.

### what can be done now

- Configure and inspect models in Model Workbench, and initiate conversations with your own provider API key.
- Configure models and allowed tools for teammates, and organize collaboration in project channels.
- View participant responses, tool activity, approval requests, artifacts, and final reports in the same channel.
- Save workspace status, conversation history and running evidence locally, using Chinese or English interface.

Tool and file access are controlled by workspace permissions. Writing a role description or binding a skill to a teammate does not mean granting it tool permissions; platform native capabilities also have their own readiness and acceptance requirements.

### How to try it out

The project is licensed under the MIT license and is currently source-first Alpha. It is recommended to start the Web UI, local daemon and CLI from the source code according to the [Getting Started Guide](https://github.com/ling-stack-org/ling-stack/blob/main/docs/getting-started.md), and then configure a chat model. Requires Git, Node.js 22.22.1+, Corepack and pnpm 10, and Rust 1.89+ and Cargo.

Model configuration, API keys, and fees come from your own provider account; inspecting the model also makes requests and may incur fees. Workspace state and history are kept locally, but requests and context are sent to the model or tool provider of your choice. "Local workbench" does not equal offline inference. The desktop package is a development preview, and the stable installation package and some native functions still have independent acceptance thresholds.

### What do I need your help to verify?

The first round is more concerned with real experience: whether you can complete startup and the first model reply according to the guide; whether you can complete this document review; which step requires guessing; whether Ling Agent summary reduces your work of sorting out opinions.

Questions can be reported through [Issue form](https://github.com/ling-stack-org/ling-stack/issues/new/choose), both in Chinese and English. Just attach the version or commit, system, minimum reproduction, and desensitized error report. Do not upload keys, databases, or private model content.

Repository: [ling-stack-org/ling-stack](https://github.com/ling-stack-org/ling-stack). If you also need this kind of collaboration, welcome to Star and pay attention to subsequent improvements.

## Show HN draft

**Title:** Show HN: Ling Stack – A local workspace for AI teammates**Submission URL:** https://github.com/ling-stack-org/ling-stack**Author comment:**

I built Ling Stack to keep work with several AI models in one project workspace: the task, teammate responses, tool activity, approval requests, artifacts, and final report.

You can start with a regular model conversation, or create a project channel and give teammates their own model and permitted tool bindings. The interface supports English and Chinese. The project is MIT-licensed and currently a source-first alpha.

For an initial trial, I suggest a small document review: ask two teammates to inspect a sample project brief from different perspectives, then ask the Ling Agent to summarize their reviews and check whether the summary is useful. The [walkthrough](https://github.com/ling-stack-org/ling-stack/blob/main/docs/community/first-project-review.md) is intended as a reproducible trial, rather than a promise of identical model output.

The recommended starting path is the Web UI, local daemon, and CLI from source. It requires Git, Node.js 22.22.1+, Corepack with pnpm 10, Rust 1.89+ with Cargo, and your own provider configuration and API key. Your provider account handles model charges; readiness checks may also incur charges. Workspace state, conversation history, and run evidence stay local, but requests and their context go to the model or tool providers you choose. This is not an offline inference claim.

Desktop packages are development previews. Stable signed installers, production support, and some native integrations still have separate release and acceptance gates. A teammate role or skill does not automatically grant tool or filesystem access.

I'd especially value feedback from developers already using several models or agents: where does the first task get stuck, and does the project channel make it easier to compare and collect the results? Bug reports and questions are welcome through the repository's issue forms; please redact credentials and private data.

Repository: [ling-stack-org/ling-stack](https://github.com/ling-stack-org/ling-stack). If it is useful to you, a star helps you follow its progress.

## Copywriting for the first batch of user invitations

This is a draft invitation that can be copied and has not yet been sent. Only contact people who are interested in this direction and continue based on their responses. Do not send in bulk.

> I have just open sourced Ling Stack, a workbench that puts AI teammates of different models into the same local project. It is currently in source code Alpha. I would like to find developers who are using multiple models or agents to try a small project document review and tell me where I get stuck and whether the results are useful. You need to start from the source code and use your own model API key. The cost is borne by your own provider account; the history is saved locally, but the task context will be sent to the selected provider. The desktop package is still in development preview. There is no need to access the private project for the first trial, you can use public examples. If you are interested, you can read [Trial Steps](https://github.com/ling-stack-org/ling-stack/blob/main/docs/community/first-project-review.md) first, and submit feedback through the repository's Issue form.
>
> Repository: [ling-stack-org/ling-stack](https://github.com/ling-stack-org/ling-stack). If the direction suits you, welcome to Star so you can follow subsequent updates.

## Feedback collection checklist

Only record the information needed to locate the problem. When the user does not want to be public, the problem is reduced to a reproduction without private content, and the workspace database or complete logs are not required.

| Information | Recording method |
| --- | --- |
| Trial environment | System, running mode, version or commit; source code trial and then record Node/pnpm version |
| Original working method | What are you currently using to accomplish similar tasks and why do you want to try Ling |
| Startup results | Whether installation, building, and opening the Web UI are complete; specific steps for getting stuck and desensitized error reports |
| Model results | Whether the first real reply is successful; only the provider/model category is recorded, and keys and private endpoints are not collected |
| First task | Whether the document review has been completed, whether the two teammates participated, and whether the Ling Agent summarized and answered the questions |
| Help needed | Which step requires maintainer explanation or intervention; can you continue without help |
| Result value | Which opinion is useful or useless, whether it reduces the work of comparison, sorting or missing inspection |
| Follow-up willingness | Whether you are willing to use it for another actual task; if not, record the primary reason |
| Publishable Materials | Screenshots and quotes will only be used after desensitization and with my explicit consent |

It is recommended to submit to the appropriate [Issue form](https://github.com/ling-stack-org/ling-stack/issues/new/choose) using the following format:

```text
Version or commit:
System and runtime:
Attempted task:
Expected result:
Actual result:
First blocking step:
Minimal reproduction and redacted error:
Why the result was useful or not useful:
```

## 7 day action list

"Day 1" begins when this verification round begins. The goal is to invite 5–10 suitable users and get at least 3 to try it; this is an action goal, not an existing user count or a promise of success. Adjusted according to actual feedback every day, Star is only used as a auxiliary observation.

| Time | Action | Today's products and completion standards |
| --- | --- | --- |
| Day 1 | The maintainer completes the entry and documentation review with two teammates on a clean example; records every step | Clarifies the actual scope of passing, failure and non-execution; if there are any stuck points, fix them first or write them down in the guide |
| Day 2 | Prepare real screenshots or short screen recordings, review README and first draft | Display tasks and results on the screen; cover keys, private paths and data; only use actual acceptance effects |
| Day 3 | The maintainer selects 5–10 target users and uses the draft above to initiate an invitation | Record whether they are willing to try it out and agree on a feedback method; do not count non-response as a trial, and do not fill in feedback on behalf of the users |
| Day 4 | Follow up with people who are willing to try it out and collect complete feedback on the first task | Distinguish between independent completion, needing help, and incomplete; list the three most frequent stuck points |
| Day 5 | Prioritize solving a major stuck point that affects the first mission and update the guide | Fix or provide a clear detour after reproducing the problem; ask those who encounter the problem to try again and record the results |
| Day 6 | After the guide and demonstration are passed, the maintainer will publish it in a matching Chinese community | Select sections according to community rules; post real cases and limitations; reply to questions and link reproducible steps |
| Day 7 | Organize the results of the first round; decide whether to expand to other communities or Show HN | Record the actual number of attempts, task completion, major problems, and next improvement; if the first round is still stuck, continue to fix it |

The first round of judgment depends on the results of the task: at least real users complete the task and explain the purpose, and then expand the dissemination. Check the target user and invitation method when no one is trying; prioritize repairing the experience when someone starts but cannot complete the task; reconfirm the value of the scene if it is still not in use after completion. Don't attribute stagnant growth to insufficient publicity by default.

## Final check before publishing

- Confirm that this document and [Project Document Review Guide](first-project-review.md) have been merged into the default branch, and the link in the post is accessible.
- Check the current README, support scope, and live demos paragraph by paragraph; remove expired or unverified promises.
- Only after the acceptance is truly completed, the demonstration video, result screenshots or the statement "has passed" will be added.
- Community posts and personal invitations are sent after review by the maintainer; screen recording and quoting other people's feedback require appropriate authorization.

**Unresolved matters:** The actual acceptance results of the first round of models and platforms, demonstration materials, invitees and timing of community release still need to be determined after actual implementation. These do not affect the preparation of materials; publishing performance promotions before the results and materials are confirmed will make it impossible for readers to check the commitment.
