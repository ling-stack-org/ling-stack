# Media production third-party workflow access

Status: active design contract

Date: 2026-07-14

Scope: Desktop web media production, single-scenario production process, ComfyUI connectivity and resumable execution

Related documents:

- [Model workbench video production bench](model-workbench-video-production-studio.md)
- [Media production experience closing](media-production-experience-refinement.md)
- [Provider Generation Runtime](provider-generation-runtime.md)

## Purpose

Ling has two layers of media capabilities: the model workbench manages pictures and video models that can be directly called; the media production manages projects, storyboards, scene operations and products. This contract adds an optional third-party workflow execution path to the scenario without replacing the existing direct generation.

ComfyUI runs as a standalone service. Ling does not embed ComfyUI source code, Python runtime, model files or custom nodes; the Ling daemon only submits workflows, tracks status and imports return files into Ling Artifact through the controlled API adapter.

## Product Model

```text
Media Project
  -> ordered Media Scenes
    -> execution mode: direct provider | external workflow
      -> Media Scene Run
        -> Media Job
          -> provider adapter | media workflow adapter
            -> Artifact
```

Direct generation and workflow generation must coexist:

- `direct` Continue to use the Model Workbench Provider Preset and existing Media Adapter;
- `workflow` Use proven workflows from the Media Production Process Library;
- Projects can save default execution methods, and scenarios can be inherited or overridden;
- Switching the execution mode does not delete the configuration of another path, making it easier for users to compare back and forth;
- Historical Scene Run always retains a snapshot of the Provider or Workflow Version at that time.

## Workflow Domain

| Object | Owns | Does not own |
| --- | --- | --- |
| Media Workflow Connection | workspace, adapter kind, Base URL, secret ref, trust policy, health status | graph, model file, original key |
| Media Workflow Definition | Stable name, description, connection, currently enabled version, archive status | Running status |
| Media Workflow Version | Immutable graph snapshot, digest, input schema, output rules, check results | Key, latest scene parameters |
| Media Workflow Run | Workflow Version, Scene Input Snapshot and Media Job Association | Final File Bytes |

Once enabled, a workflow version is no longer modified in place. Re-import JSON to create a new version, and the number of affected scenes will be displayed before the new version is enabled. Older runs do not follow new version changes.

## ComfyUI V1 Contract

V1 supports self-hosted ComfyUI and Comfy Cloud, only accepting API-format JSON.

Connection checks verify node availability via `/api/object_info` and automatically identify current jobs API or legacy prompt/history API. The running process is:

1. The daemon verifies the scenario, workflow version, connection and key status;
2. Write prompt, ratio, duration, seed and reference artifacts to the controlled node/input map;
3. The reference image is uploaded to `/api/upload/image` by the daemon, and the local absolute path is not passed;
4. Submit graph through `/api/prompt`, persist `prompt_id` or job id;
5. Query `/api/jobs/{id}` first, and the old version will fall back to history;
6. Precise cancellation is only enabled when the API supports the specified job. If the global interrupt is not called, it will interrupt other tasks;
7. The product is only downloaded through the same-origin `/api/view` path known by the adapter, and then imported into Ling Artifact.

Ling does not parse or manage models used internally by ComfyUI. These models are managed by the ComfyUI environment and do not appear in the Ling model workbench.

## Input And Output Schema

Generate secure forms from graph and object info on import. V1 only allows:

- Scalar fields such as text, number, boolean, select, etc.;
- image artifact reference;
- `prompt / negative_prompt / ratio / duration / seed / reference_image / custom` semantics;
- Exact node id + input name mapping.

Users are not allowed to write JavaScript, JSONPath, URL expressions, header templates, or local paths.

Output rules can only select output nodes in the graph and the desired `image / video`. The test run must actually return the corresponding media for the process to be enabled.

## Experience Contract

- The floating project panel on the left side of media production provides the entrance to the "production process";
- The process library uses temporary overlay and does not add a permanent sidebar;
- The process library has two in-page views: "Process/Connection";
- The connection view uses a compact two-line data row: the name and address are omitted in a single line, the connection status is fixed on the right side, and the page is not stretched due to long addresses;
- The import step is "Select JSON → Check Node → Map Input and Output → Trial Run → Enable";
- There is no media cost for connection checks and static checks;
- The user clicks "Trial Run", "Generate this Scenario" or "Generate N Scenarios" in batch confirmation, which constitutes explicit authorization. After the task is created, it will be started directly by the daemon without entering the approval center again;
- The default layer does not show graph JSON, remote id, node id, secret ref and raw response.

## Durable Execution

Media execution must not wait in a loop for a long task within an HTTP request. After successful submission, `202` is returned, and the background dispatcher schedules a single poll according to `nextPollAt` of the execution handle:

- Persistence status and next time after each poll;
- The daemon continues non-terminal tasks after restarting;
- The runtime work unit and semaphore lease last until the task final state;
- Provider and Workflow implementation share status, cancellation, event, artifact, and build task pages; historical `media_cost` approval record continues to be readable, but the new media production task no longer creates the approval.

## Security Boundaries

- The key only uses `env:` or `keychain:` ref, the browser does not receive the key value;
- Base URL locks origin, redirect must be re-verified;
- localhost and LAN connections require users to explicitly mark self-hosted connections as trusted;
- Prevent DNS rebinding, redirect bypass, cross-workspace artifacts and unlimited file downloads;
- Pictures continue to use the 25 MB single file limit, and videos continue to use the 512 MB single file limit;
- The execution handle does not store API Keys, Authorization Headers, full external responses, or unmasked input.

## Non-Goals

- Package ComfyUI source code, models or Python runtime into Ling;
- Edit the ComfyUI node graph within Ling;
- Project-level workflow, video splicing, editing, transitions, subtitles, dubbing and FFmpeg production;
- Any HTTP, Webhook, user-defined request template;
- V1 implements Dify, Flowise, Langflow, fal or Replicate at the same time;
- Modify selection semantics for chats, channels, AI teammates, or model workbench.

## Acceptance Criteria

- Old projects, scenes and media jobs are automatically migrated to direct generation, and Seedance and independent generation tasks are not rolled back;
- Users can create ComfyUI connections, import API JSON, complete mapping, test run and enable in media production;
- Scenarios can be switched between direct generation and verified workflows;
- Sequential generation can contain two execution sources at the same time, and each scene still has an independent Media Job;
- After the daemon is restarted, the ComfyUI task resumes polling and the product enters Ling Artifact;
- Unverified, missing nodes, missing keys, cross-border materials or over-limit products are blocked with Chinese readable reasons;
- The canvas returns to full space after closing the process library under 1440x1000 and 1280x800.
