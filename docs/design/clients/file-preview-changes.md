# File preview and change switching

Status: Implemented
Scope of application: File preview and change review on the right side shared by Web and Desktop.

## Goals and Entrances

Provides "File/Change" switch in file preview. Normal workspace files display the current file by default, change
Displays Git uncommitted changes in the current workspace; when entering from task changes, the differences recorded in the task are displayed by default, and can
Switch to the current file contents. The title and scope must clearly distinguish between "changes to the current workspace" and "changes to this task".
Historical tasks must not roll back the current Git diff. Retains existing full review, recovery and external opening functionality.

## Data and Permissions

- Task differences follow the scoped review and revision of Turn/Run/Workflow; only authorized paths are displayed.
  The current file preview is reconstructed and reviewed by the server, verifying the version and file identity, using the recorded execution directory; cross-directory
  Or a clear reminder that it is not available when the evidence cannot be confirmed.
- Ordinary workspace files follow workspace changes; match the repository root directory and trusted path to maintain temporary storage and
  The true meaning of the unstaged layer; when both layers of the same file are modified, they are displayed separately. When the file list is truncated, absent files shall not be asserted as unmodified.
- Resources opened through a capability must maintain the scope of the capability and original evidence; they must not be opened with a bare path
  Fallback to wider read interface. Explicit prompts are unavailable without appropriate differential authorization.
- Desktop does not guess the workspace ownership of any local file, nor does it automatically hand over the local path to daemons in other directories.
- The file content and historical differences belong to different times: the file page is clearly the current content; when historical evidence is missing or damaged
  Display is unavailable and cannot be replaced by workspace differences.

## display and status

Difference uses existing DiffViewer and theme semantic color to display file name, status, number of added and deleted lines, context and
Truncate prompt. Loading, no modification, non-Git directory, read failure, binary, over-limit and deleted files are required
There are distinguishable states. The results of old requests must not be displayed when opening a new file, changing scope, or quickly switching.
Switching does not modify files and does not implicitly perform recovery; the operation follows the original authorization and life cycle.

## verify

Covers common file and task entries, switching and returning, staged/unstaged, untracked, deletion and renaming,
No changes, non-Git, incomplete evidence, truncation, read failure, fast switching and permission isolation. Run the web
Type checking, related behavioral testing and browser interaction, using an isolated real Git repository to verify the actual daemon
Change data; record the difference between simulated data and real services, check for browser errors and take screenshots. Association implementation adopts
Existing package testing and CI, any new modules must comply with the workspace CI contract.
