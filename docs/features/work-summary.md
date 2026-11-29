# Work summary

Status: current implementation reference
Owner: Web and Daemon maintainers
Last verified: 2026-11-25
Document type: feature reference
Code anchors: `packages/contracts/src/work-summary.ts`, `packages/daemon/src/features/work-summary/`, `apps/web/src/features/workspace/work-summary/`
Test anchors: `packages/daemon/test/work-summary.test.mjs`, `packages/daemon/test/work-summary-routes.test.mjs`, `apps/web/e2e/work-summary.spec.ts`

Click "Summary" at the top of the channel, general conversation, and AI teammate private chat to open the work summary on the right. When opened, the "Current Session" is displayed, and you can switch to the "Project Overview" in the same panel.

- **Current session** retains the environment, progress and context entry of the page it is on. Supplement the branches and uncommitted changes of the current workspace when it is identified. Normal conversations and private chats search for workspaces by session identity, and channels are searched by the currently bound execution directory.
- **Project Overview** Grouped by working directory, showing project name, number of sessions, and number of known workspaces. Each group can be expanded to see session status, uncommitted changes, and the last three commits. Multiple sessions that share a working tree share the same changes and commits. The associated GitHub PR and CI status is at the bottom, and the form can be expanded to associate existing PRs.
- In a window that supports the review workbench on the right, clicking on the change row will open a Diff of the selected working directory relative to HEAD. The narrow window can still read summaries and expand groups.

## Data and boundaries

- `GET /workspace/work-summary?cwd=...` reads the summary of the currently opened project and returns `WorkSummaryResponse`; returns 404 when the project has not been loaded.
- PR association uses `POST /workspace/work-summary/pull-requests?cwd=...`, JSON body is `{ "url": "https://github.com/owner/repo/pull/123" }`; unbinding uses `DELETE` of the same path, and passes in `cwd` and `url` in the query parameters.
- Changes are calculated from HEAD to the final working directory contents, including untracked text for bounded reads. Files that are reversely modified to HEAD content after being temporarily saved will be offset. Binary counting is done separately, and the number of rows added or deleted is not fictitious.
- A maximum of 500 threads, 500 channels, 500 private chat owners and 20 different source paths can be read at a time. There will be a prompt if the limit is exceeded. Untracked files are read up to 200 of up to 1 MiB each, for a total of up to 8 MiB; incomplete statistics appear as unknown and cannot be treated as zero.
- Git summaries are cached for 10 seconds and PR status is cached for 30 seconds; refreshed every 15 seconds while the panel is open and the page is visible. Control plane changes are merged and refreshed. Close the panel to stop polling. If the refresh fails, the last data and update time will be retained.
- Only uses known bindings, run paths, and working directories for the current project; does not scan other repositories on the machine. The API continues to use local Origin and trusted workspace verification, and reading the summary will not initialize other project stores.
- The change details call `GET /workspace/changes?cwd=...&baseline=head`, which inherits the bounded preview of the existing review drawer; the display is truncated when the preview limit is exceeded. Entries that do not pass `baseline` still use the original temporary storage area and working directory comparison method.

## GitHub PR

Maximum of 30 PRs associated with each project, only `https://github.com/owner/repo/pull/number` accepted. Associations are saved in the project SQLite store and can be unbundled and persisted across reboots. It does not create, merge, or modify GitHub PRs.

The daemon reads `GITHUB_TOKEN` or `GH_TOKEN` via an existing SecretResolver. When not configured, GitHub is not requested, the PR link that can be opened is still retained, and it is displayed as not connected. After configuration, read the CI status of draft/open/merged/closed and the current head SHA; missing, incomplete paging, or failure cannot be displayed as success.

## Module responsibilities

- `packages/contracts/src/work-summary.ts` defines the transfer contract; the API client encapsulates read, PR association, and net change detail requests.
- `packages/core/src/storage/sqlite/work-summary-store.ts` saves PR association, migration 176 creates table.
- `packages/daemon/src/features/work-summary/` Separate routing, aggregation, Git, GitHub, and bounded caching.
- `apps/web/src/features/workspace/work-summary/` Separately share navigation context, panels, groups, changes, commits, PR lines, and refresh status. The three session pages retain their respective drawer controllers.
- `WorkspaceClientView.tsx` retains channel arrangement, and types, environment loading, panel navigation, title area and pop-up layer combinations are extracted to adjacent modules.

## Validation scope

Automation covers net offsets, special paths, no HEAD, binary and read limits for real staging Git repositories, as well as SQLite associated persistence, HTTP permission boundaries, PR current SHA determinations. The browser test covers three session entrances, keyboard switching of tabs and group expansion, sharing statistics, lazy loading of Diff by selected work, PR association and unbinding, refresh failure and narrow windows. The browser's GitHub status uses mock data.

This new addition of special copy is available in English and Simplified Chinese. Entries with missing translations in other languages will fall back to English, and existing translations will continue to be used.
