# Try a first project review

Use two AI teammates to review one small project brief, then compare their responses
in the same channel. This trial uses public sample text and asks for discussion only.
It does not require shell access, file changes, Office, or Computer Use.

## Start with one working model

Follow [Getting started](../getting-started.md) to start the Web UI and daemon from
source. In **Settings → Model Workbench**, configure your own chat model and run**Check**. Confirm a normal conversation returns a final response before adding
teammates. Model checks and replies use your provider account and may incur charges.

Ling stores workspace state and history locally. The prompt and its context go to
the providers you choose. This trial is not an offline-inference demonstration.

## Set up the review

1. Copy the [sample project brief](../../examples/project-review/README.md) into a
 disposable local folder. Keep private code, credentials, and real customer data
 out of this first trial.
2. In **Settings → Teammate Management**, configure two teammates. Give one a
 requirements-review role and the other an acceptance-review role. Bind each to a
 checked chat model; they can share a model for this trial, or use different models.
 A role or skill does not grant tools or file permission.
3. Open **Channels**, create a project channel called**Project review**, select the
 disposable folder, choose a checked Ling Agent model, and add both teammates.
4. Paste the brief into a message. Select a teammate through the channel's mention
 picker when asking for that teammate's review. Ask for discussion only;
 this first trial does not ask the agents to execute work or modify files.

Start with this prompt for the requirements reviewer:

```text
Review the sample project brief below. Identify up to three missing requirements
that need a decision before implementation. Explain why each affects the first
version. Keep the scope small; do not implement anything or change files.

[Paste the Team Notes sample brief here.]
```

Wait for the requirements reviewer's final response. Then mention the acceptance
reviewer through the picker in the same channel:

```text
Review the sample brief and the requirements review above. Propose three concrete
acceptance checks for the first version. Separate required decisions from optional
improvements. Do not implement anything or change files.
```

Wait for the acceptance reviewer's final response. Finally ask the Ling Agent to
summarize the two reviews, without mentioning either teammate:

```text
Summarize the reviews in this channel as a short decision list: decisions needed
before implementation, three acceptance checks, and improvements that can wait.
Use the actual reviews; do not claim any code was changed or tested.
```

## Check the result

- Both requested teammates have a final response in the channel.
- The acceptance checks describe observable outcomes rather than general advice.
- The summary references the reviews and separates required decisions from later work.
- No file changes or execution are reported for this discussion-only trial.

This is an initial collaboration check, not a benchmark of model quality or an
acceptance test for tool execution. Responses vary by provider and model. For later
tasks that need tools, review tool bindings, workspace permissions, and approval
requests first; then inspect actual artifacts and execution evidence.

## Tell us where it gets stuck

Use the [Issue forms](https://github.com/ling-stack-org/ling-stack/issues/new/choose)
and include your version or commit, OS, the first failing step, and a minimal
reproduction. Share redacted errors only. Say whether you completed the review and
which part of the result was useful; do not upload keys or workspace databases.

## Chinese quick instructions

First press [Getting Started Guide](../getting-started.md) to start the Web and daemon, configure your own chat model and pass
**Check**, confirm that normal dialogue can get the final reply. Model checking and responses may incur vendor fees.

Copy [Sample Project Description](../../examples/project-review/README.md) to a temporary directory.
Configure two teammates in **Settings → Teammate Management**, respectively responsible for the requirements boundary and acceptance conditions,
Bind the model that passes the check; then create a project channel in **Channels** and add two teammates.

For the first time, just discuss: paste the sample text, and ask two teammates to review it by mentioning the selector through the members of the channel.
Wait for the final reply from the requesting teammate before mentioning the acceptance teammate. After waiting for the final reply from the acceptance teammate, clear the mention from the teammate.
Ask Ling Agent to summarize "matters that need to be decided before implementation, three observable acceptance conditions, and improvements that can be made later."
You can use the same model or configure the models separately; no open shell or file modification permissions are required.

The completion criteria are that both teammates return final opinions, the summary can correspond to the actual review, and there is no claim to modify or test the code.
Status and history are saved locally, and task context is still sent to your selected provider. Whether the stuck steps and results are
Just submit useful feedback to Issue; source code Alpha, discussion demonstration and native tool acceptance are different scopes.
