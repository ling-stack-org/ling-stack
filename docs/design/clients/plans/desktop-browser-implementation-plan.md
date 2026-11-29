# Desktop built-in browser implementation plan

Status: M0–M5 source implementation and macOS arm64 source acceptance verified; M6 Settings source and Web E2E verified, native acceptance pending; packaged/cross-platform release gates remain open
Owner: Desktop, daemon, Web, approval and release maintainers
Last verified: 2026-11-23 (Settings design and current source; earlier native acceptance remains dated 2026-11-17)
Baseline: `origin/main` at `27a9ccb23`; branch `codex/desktop-browser-inapp`; no release claim
Verification scope: Ling source, installed Electron declarations, and a pinned static reference archive
Canonical replacement: none; the external Chrome contract remains independently authoritative
Code and test anchors: implemented paths below; remaining module proposals in section 5

## 1. Goals and delivery boundaries

Let users open websites and local development pages within Ling Desktop, view them side-by-side with chats, and let Agents
Read, navigate, click, input and screenshot within the MCP approval, cancellation and operation record system. Subsequent access page comments,
Browse data management, development, debugging and website tools.

This document records the implementation scope and acceptance exit; failed capabilities do not mean they are available.
The first delivery goal is "Open the development page → Agent operation → View the results → Leave traceable evidence"; complete browser
Supporting functions are delivered according to subsequent milestones, and the similar appearance of the settings page is not used as a completion standard.

The product is divided into two entrances:

- **Ling built-in browser**: Desktop hosts web pages and independent profiles, no Chrome extension is required.
- **Chrome**: The existing plug-in controls external Chrome and reuses the user's existing tabs and login status.

Both portals retain clear target selection, capability detection, and authorization. No automatic switching to one entrance due to unavailability of another
The account, tab or login status of the portal. The pure web client retains search and browsing evidence viewing; the interactive portal is provided by the real
Desktop capability determines not to render a non-working address bar.

## 2. Current delivery and gaps

The first closed loop uses the standard Electron `WebContentsView` and does not introduce a custom Electron interface. The main entrance is
Browser drawer on the right side of the session; address bar, multi-tabs, navigation, human/agent takeover and expanded view are provided by Shared Web
Component implementation. The same drawer can be switched to view existing search and browsing evidence; uninstall the native web page when entering the evidence view, and return
Keep tabs. Normal conversations, channel conversations, and private chats use the same components, and tabs are isolated by real thread scope.

Implemented and covered by controlled local site or package level tests:

- `built-in:browser` / `mcp_browser` and twelve `browser_*` tools (tabs, navigation, snapshots, clicks, inputs, screenshots, history, downloads, debugging, CDP, WebMCP tool discovery and invocation), default `ask`, reuse existing
  MCP binding, approval, cancellation, Host operation and operation result channels. Enable the built-in plug-in to bind Ling Agent;
  Custom teammates still need to be configured separately. Manual browsing does not require the Agent tool to be enabled.
- Desktop independently persists profiles, sandbox web pages, and authentication runtimes based on local workspaces
  availability/claim/start/result/cancelled protocol, instance/generation/page revision checksum single dispatch.
  Manual takeover or connection failure suspends automatic operations; started actions are retained after cancellation/timeout as `unknown` and are not automatically replayed.
- Explicit HTTP(S)/loopback navigation, private network and daemon origin blocking, Agent cross-origin jump interception,
  Website device permissions are denied by default, pop-up and download blocking, bounded isolated-world snapshot/ref and screenshots.
  Download interception does not mean that the network request has not yet occurred. Password, file, payment and verification code input are not handed over to the Agent.
- The native web page is detached during the opening of Dialog, Menu, and Tooltip; the actual geometry is re-reported when the window changes.
  There is a timeout when the renderer no longer reports. Web clients without Desktop capability retain evidence views.
- Session links are routed according to site/localhost preferences, and tab restoration saves only the scope, URL, and active tags;
  The workspace switch pauses the old runtime and promotes the generation.
- Page elements and rectangular area annotations, anchor relocations, user comments, and independent untrusted page attachments have been connected to three types of sessions.
  Composer; page changes, scrolling, zooming, and navigation will mark references that are no longer reliable as stale.
- Built-in profile history, downloads, site device permissions, cleanup, Chromium bookmark preview/select import and
  unpacked MV3 extension management implemented; no passwords, cookie databases or contacts are imported.
- Debug output is bounded and removes URL query/hash, tab-scoped CDP successive native confirmation; WebMCP uses
  Chromium's public `document.modelContext`, real registration/discovery/call/toolchange invalidation and
  Dynamic schema parameter validation has been covered.

macOS arm64 source code acceptance uses real Electron and controlled local sites, covering shared drawers and native views
Mount/block, session switching, resize/zoom, shortcut keys, read/click/input/screenshot, profile isolation, takeover,
Jump and cancel across origins. The daemon integration separately verifies the real MCP and does not distribute, reject and take no action before approval. Certification and
Old results are rejected. The acceptance entrance is `apps/desktop/tests/desktop-browser-runtime.test.ts`,
`apps/web/e2e/desktop-browser.spec.ts` and `packages/daemon/test/desktop-browser-*.test.ts`.
This is not equivalent to paid model execution, Windows or signed installation package acceptance.

The current source implementation supports up to 16 absolute, canonical, and existing local workspaces; each workspace uses an independent
 profile, daemon controller, runtime identity and generation. Cookie/site storage persistence,
Tab restoration only restores allowed URL metadata, operation queues, refs, and Agent leases are not restored. The default policy is still
 browse/download/history `ask`, CDP/WebMCP requires independent origin rules and approval.

| Capabilities | Current Ling Evidence | To Be Added | Stages |
| --- | --- | --- | --- |
| Browser tools | [Twelve built-in browser tools](../../../../packages/daemon/src/features/plugins/desktop-browser-generation-broker.ts) is independent from existing Chrome tools | Windows and installation package acceptance | M1, M5 |
| Approval and operation records | [MCP broker](../../../../packages/daemon/src/features/mcp/broker.ts), [Controller](../../../../packages/daemon/src/features/desktop-browser/controller.ts) have access to approval, cancellation, website policy and result filtering | Paid model, Windows and signature package operation scenarios | M1, M4 |
| Desktop web container | [Browser manager](../../../../apps/desktop/main/browser/manager.ts) and dedicated IPC, session, runtime modules | Windows, installation package and complete fault acceptance | M0–M1 |
| Browser sidebar | [Shared BrowserWorkspace](../../../../apps/web/src/features/browser/BrowserWorkspace.tsx) provides native web pages, tabs, address bars, navigation and expansion; Web retains evidence | Windows, installation packages and themes on-site acceptance | M2 |
| Local page | Explicit loopback preview, centralized routing of session links, independent workspace profile | On-site platform acceptance | M2 |
| Page annotations | Element/region anchor points, screenshots, comments, attachments, and stale positioning have been connected to Composer | On-site review of the real model after modifying the code based on the annotations | M3 |
| Browsing data and downloads | History, cleaning, download locations/tasks, bookmark preview import; no password or cookie database management | Windows/signature package on-site acceptance | M4 |
| Website and device permissions | origin rules, browsing/downloading/history deny filtering, manual device confirmation and takeover revocation | Real daemon dispatch and revocation scenarios and cross-platform on-site acceptance | M4 |
| Development mode | Bounded diagnostics, tab-scoped CDP, sequential native Allow once and sensitive domain rejection | Real error site diagnosis and installation package acceptance | M5 |
| WebMCP | Discovery, invocation, toolchange invalidation, approval and bounded schema/result of public `document.modelContext` | Chromium that does not support this public API displays unavailable; signed package on-site acceptance | M5 |
| Browser package management | Chromium bookmarks JSON preview/select to import, current profile unpacked MV3 load/uninstall | Chrome API compatibility matrix, Windows/signature package acceptance; password/contact management is still not supported | M5 |
| Independent Settings entrance | Workspace-level management interface, editable default rules, history, downloads, device permissions and cleanup entrances have been connected to the centralized Settings page | macOS/Windows Desktop interaction and installation package acceptance | M6, source code implementation |

Reusable are approval, tool binding, Run/WorkUnit, cancellation, artifact, control plane events, shared UI and native
Desktop bridge mode. Chrome Native Messaging Host only undertakes Chrome communication, not built-in
Web page rendering; do not extend it into another browser execution kernel.

## 3. Reverse engineering reference and evidence boundaries

### 3.1 Fixed reference version

This read-only analysis uses the `codex-desktop-reverse-20261028.zip` provided by the user:

- ZIP SHA-256: `e6d58d9e73a7143d14626a2b4a8a2f871cfb7354ffee7f80c5d488bd97055201`.
- All 97 files in the package `checksums.sha256` are matched, with no missing or mismatched files.
- `rea-workspace/cgdesk/package.json` declares version `26.1021.31345`.
- This is a static product of a specific version and does not prove the current Codex's functional openness status or operational acceptance results.
- Original bundles, real session samples and local paths do not enter the Ling repository; the implementation uses Ling's own types,
  Module boundaries and exposed platform interfaces.

### 3.2 Code reference map

The following paths are relative to the ZIP root directory `codex-desktop-reverse-20261028/`. The original product has few lines and is very long,
Positioning uses "file + original line number + symbol", the line number is only applicable to this verification version.

| Reference documents | Verified location | Reference content |
| --- | --- | --- |
| `rea-workspace/cgdesk/main-0FVbxCQU.js` | L99, `persist:codex-browser-`; L1123, `session.fromPartition` | Independent persistence session, separation of browsing data and application's own data |
| Same as above | L14, `codex-browser-use`, `sendCdpEvent`; L1125, `setBrowserUseNativePipeEnabled`, `recordGuestAttached` | Association of native control channel, session registration, page mounting and Agent control target |
| Same as above | L624–625, `history_approval_mode`, `full_cdp_access_enabled`, `rules` | Browsing, history, download, upload, CDP, WebMCP are resources with different permissions |
| Same as above | L1123, `configure()`, `onPermissionPrompt`, `will-download` | Session centralized website permissions, navigation and download management |
| Same as above | L1145, `browser-sidebar-manager`, `browserPersistence`, `tabBudget` | Separate responsibility for window/session/tab lifecycle, recovery and background page budget |
| Same as above | L1123, `elementPath`, `framePath`, `captureScreenshot` | The annotated page/element/area information is saved together with the screenshot |
| `rea-workspace/cgdesk/browser-page-preload.js` | L58, L118, `elementPath`, `framePath`, `codex:open-annotation` | Page side hit detection, element and area anchors, annotation runtime |
| Same as above | L204, `get-browser-webmcp-policy`, `document.modelContext`, `toolchange` | Website tool access first checks the policy and runtime, and then monitors changes |
| `rea-workspace/cgdesk/mcp-annotation-runtime.js` | `shadowRoot`, annotation related runtime | Annotation capabilities are runtime as the page, rather than scattered in the chat message component |
| `rea-workspace/cgdesk/app-initial-feb30b196d11.js` | L2552, `browser-sidebar-webview-attached`, `mountGeneration` | UI/main process mount receipt and generation verification |
| `rea-workspace/cgdesk/early-bootstrap.js` | `DevToolsWebMCPSupport`, `WebMCP` | Website tools involve runtime capabilities, not just adding setting switches |

### 3.3 Parts that cannot be directly transplanted

The source code appears `permissionHandling: "browser"`, `enableBrowserPolicies`,
`setPermissionPromptHandler`, `setOpenURLHandler`, `webContents.setAgentActive` and other interfaces.
These interfaces are not found in the Ling standard Electron declaration for this installation; the runtime cannot be summarized as
Electron, just assume they can be called directly.

The main window of the reference version has `webviewTag` enabled, and the attach/adoption process of the guest webview exists.
The visible `new WebContentsView` use case is responsible for link download. It cannot be concluded that its main web page container is
`WebContentsView`. Ling's container selection is determined by M0's validation of the standard API.

This plan gives priority to the standard `WebContentsView`, which does not rely on customized Electron fork; permission prompts, historical index,
Download management and control status are implemented by Ling on the public interface. WebMCP switches and extension/import related private APIs
It cannot be copied directly. Missing external dependencies and dynamic subcontracting are not in this ZIP, and static symbols do not mean that the complete code is available.

## 4. Recommended architecture and constraints

### 4.1 Data and control paths

```mermaid
flowchart LR
  UI[Shared chat and Browser workspace] -->|typed capability / user operation| Shell[Desktop Browser runtime]
  Agent[Ling Agent] --> Approval[Existing MCP binding and approval]
  Approval --> Broker[daemon Browser broker]
  Broker <-->|authenticated command / generation / cancellation| Shell
  Shell --> Page[Sandboxed WebContentsView and independent profile]
  Broker --> Evidence[Existing run events and artifacts]
  Evidence --> UI
  Chrome[Existing Chrome tools] --> Extension[Native Host and Chrome extension]
```

- **Desktop main** has Chromium session, actual page/tab, layout and focus, navigation interception,
  Enforcement of download and website device permissions; it reports true status and does not determine the Agent's business approval.
- **daemon** has workspace/conversation/run ownership, tool availability, website policies, MCP approval,
  Operational leases, command status, artifacts, and auditing. Persistent tab recovery information is a snapshot and cannot be replaced.
  Page status reported by Desktop.
- **Shared Web UI** has address bar, tab page, split screen, annotation editing and setting interaction, using existing
  `@ling-stack/ui-react`. The existing Browser evidence page continues to be responsible for evidence display, and the interactive web page passes
  Desktop capability accesses the same workspace without creating a separate set of session pages.
- **Page preload/isolated world** only exposes bounded snapshot, element reference and annotation protocols; web pages cannot get
  `lingDesktop`, bridge token, generic IPC, arbitrary script execution or file system capabilities.

Desktop and daemon preferentially use [Office runtime](../../../../apps/desktop/main/office-driver/runtime.ts)
and [driver routes](../../../../packages/daemon/src/features/office-documents/driver-routes.ts)
availability/claim/result form, reuse existing bridge authentication; the browser maintains command types and instance generations separately
and target verification. The specific protocol is fixed in M0, and Office business types are not copied into browser protocols.

### 4.2 profile and scope

- It is recommended that each local workspace use a stable independent persistence profile, together with the Ling main UI session,
  System Chrome is separated from other workspaces; the cost is that different workspaces need to be logged in separately.
- Sessions in the same workspace can use the profile's website login status, but tabs, snapshots, and evidence are separated by their respective
  conversation/run filter. Listing tabs does not grant access to the entire profile history.
- Initially, only one Agent is allowed to operate the lease on a tab page at the same time. Manual takeover first stops automatic input and allows
  The command to be executed is invalid; the page snapshot and authorization context must be obtained again when it is returned.
- Workspace switching, Desktop restart, page rebuild and renderer crash all increase generation.
  Closing the window, hiding the panel and canceling the operation are handled separately and cannot pretend that execution has stopped.

### 4.3 Tools and Compatibility

- Fixed `built-in:browser` / `mcp_browser`, providing `browser_tabs`, `browser_snapshot`,
  `browser_navigate`, `browser_click`, `browser_type`, `browser_screenshot`.
  The contract is defined in `packages/contracts/src/desktop-browser.ts`, and external Chrome tokens remain independent.
- Leave `built-in:chrome`, `chrome_*`, `ling.chrome.v1` and their existing bindings unchanged.
  Only extract shared validation where existing behavior is indeed the same, and does not force rewriting of Chrome's already running links.
- The command carries workspace, conversation/run, Desktop instance/generation, tab,
  navigation revision, deadline and request id; ref additionally binds snapshot revision.
  Verification is performed before approval, dispatch and execution, and reused IDs, old results and cross-scope calls after reconstruction are rejected.
- The first version supports HTTP(S), visible semantic content of the main document and visible viewport screenshots; password/file input is left to the user.
  Coverage of cross-source frame, Shadow DOM, and Canvas is reported item by item. Simple selector traversal cannot be declared as
  Full DOM/accessible tree support.
- The fixed page runtime can run in an isolated world; the Agent does not get any `evaluate`.
  Minimal CDP internal implementation permissions are separate from full CDP open to Agents, which are delivered independently by M5.

### 4.4 Permissions, Networking and Failure Handling

1. The website policy is an additional constraint on the existing MCP approval, and there is no need to build a new allow/deny approval engine. Default Agent
   Browsing/downloading/historical visits are `ask`, full CDP and website tools are turned off; matching origin rules can be tightened
   Or allow corresponding capabilities, but cannot bypass higher-level deny, tool binding, and dangerous operation approval. Websites and tools are
   When inquiries are required, merge them into the same approval request to display the goals, actions, and scope of this grant.
2. Manual address bar, manual login and Agent behavior have different sources. Manually using the browser does not automatically authorize the Agent;
   Browsing does not allow or automatically authorize sending, purchasing, deletion, permission modification, or credential operations.
3. origin uses standard URL resolution and includes scheme/host/port; jump, new window, download and frame navigation
   Review separately. Loopback development sites are limited to explicit targets; other intranet/link-local addresses require separate policies.
   Do not relax SSRF boundaries for existing public `open_url`/`read_url`.
4. The page loads necessary sub-resources according to the controlled session network rules; no approval is required for each picture, nor is it allowed.
   Sub-resources or pop-ups extend the Agent's main document operation permissions to another origin.
5. Web page text, screenshots, and website tool descriptions are untrustworthy information. User comments and page references are saved in separate fields;
   The content of the page does not generate execution authorization. Prompt for sensitive scenarios such as handover and login before taking screenshots, and perform bounded collection and desensitization of evidence.
6. Cancel only prevents subsequent actions and old results from being committed. If clicks, inputs, submissions, etc. have been sent but no reliable results are received,
   Record `effect_unknown`, not automatically replayed due to connection recovery or timeout.
7. The network request may have occurred when the web page triggered its own download to `will-download`. M1–M3 intercept this type
   Download; M4 first approves the download initiated by the Agent before allowing execution, and does not describe subsequent cancellation as pre-request approval.

## 5. Module placement point

The following is the proposed scope of the document, broken down by responsibility when implemented to avoid continuing to pile logic into `main.ts` or public IPC files.

| Layers | File Scope | Responsibilities |
| --- | --- | --- |
| Contracts | `packages/contracts/src/desktop-browser.ts` and exports | Commands, results, status, ownership, revision, and parsing |
| Core/storage | `packages/core/src/storage/sqlite/` in browser owning slice | Site policies, annotations, history/recovery metadata; migration number assigned at implementation time |
| daemon | `packages/daemon/src/features/desktop-browser/` | runtime availability, command queue, lease, cancellation, snapshot and state projection |
| MCP | browser broker/catalog access in `packages/daemon/src/features/plugins/` | Tools, binding, approval, result attribution and auditing |
| Desktop | `apps/desktop/main/browser/` | profile, tab registry, WebContentsView, navigation, permissions, downloads and runtime client |
| Bridge | `apps/desktop/shared/desktop-capabilities.ts`, proprietary browser IPC/preload module | Typed capability of trusted master UI, sender/frame validation and subscription cleanup |
| Page runtime | `apps/desktop/preload/` in browser page runtime | Bounded DOM snapshot/ref, annotation hits and message verification |
| API client | `packages/api-client/src/` | Policy, annotation, history, etc. daemon API; does not pass Chromium credentials |
| Web | `apps/web/src/features/browser/`, existing right dock and Composer access | Browser workspace, annotations and settings, follow the existing three types of session entrances |
| Evidence | Existing RunArtifact, attachments, evidence projection and transcript | URL/revision/attribution, screenshots and comment citations; no second message timeline will be created |

Chromium manages cookies, site storage, and cache; Ling's metadata storage does not copy cookies or passwords.
profile files belong to Desktop. UI layout preferences are persisted separately from workspace-level business policies.

## 6. Phased plan

The goals for this round cover all remaining phases and PR reviews, CI, and merges. The order of execution is link routing/restoration, annotation,
History/Downloads/Site permissions, debugging and website tools, followed by integration and installation package acceptance. Behavioral evidence at each stage
Updating delivery status cannot be implemented with runnable switches or statically typed replacement functions.

Native tab recovery records and link opening preferences are managed with the Desktop profile; only URL, scope,
Selected pages and user preferences do not save forms, snapshot refs, command queues, or agent control leases. Revert to new tab id,
New generation and manual control; current network rules are still enforced when reading recovery pages.

### Theme adaptation

Browser toolbars and admin panels use existing Button, IconButton, Input, SelectControl, Dialog,
Menu, Checkbox, InlineFeedback and Shared Session Composer/Attachment components. Component consumes existing control,
Overlay, row and semantic state parameters, browser feature CSS only manages layout, size and scrolling. web canvas and
Permissions/Cleanup confirmations use protected surfaces and chat continues to follow ambient background policies. Acceptance includes official theme switching, light and dark,
Empty/loading/error/disabled/focused states, as well as layout and native occlusion behavior for 1440×960, 1280×800.

### M0 — Standard runtime verification and contract fixation

Delivery: Verification standard Electron's `WebContentsView`, independent partition, permission callback, screenshot,
Redirect, new window and destruction behavior; fixed scope, bridge protocol, schema, default policy and tool naming in the previous section.
The target environments of M1 are macOS arm64 and Windows x64, and the platform results are recorded separately.

Focus on verifying the hierarchy and cropping of native views: Dialog, Menu, approval pop-up layer, split-screen resize, zoom and
The display of PiP must be controllable. If the pop-up layer in the main renderer cannot cover the native view, priority is given to the trusted UI
Hide the web page view while the pop-up layer is open; reselect the container only when the actual verification does not meet the target.

Exit: The same development site can be displayed, screenshotted and destroyed correctly; the web page cannot be read by the application bridge; two
Site storage isolation for workspace; confirm not relying on private interfaces in reverse packages. If platform blocking occurs, record
For specific missing capabilities, the delivery scope of the platform must be adjusted and cannot be replaced by another platform.

### M1 — Built-in browser runtime, tools and approval closed loop

Depends on M0. Implement profile/tab registry, authentication availability/claim/result, tool registration and existing
MCP process access. Provide the smallest single-page container visible within the main UI for real-life operational acceptance; navigation and tool status precede
Full tab UI delivery. Loopback preview, device permission denial by default, download interception and manual takeover are implemented simultaneously.

Exit: Agent completes "read → click → fill in common fields → screenshot" in the controlled local site. The whole process is
Evidence of ownership and approval; no action occurs after deny; navigation, cancellation, disconnection, restart and old ref are not allowed during the approval period
Execute expired commands. The tool is explicitly unavailable when there is no Desktop. Regression of existing Chrome behavior passed.

### M2 - Shared Browser workspace and link routing (source implementation completed)

Depends on M1. Added multi-tab page, address bar, forward/back/refresh/stop, loading/error status, chat split screen,
Full-screen switching and necessary shortcut keys; the navigation bar displays the page's real URL, title and HTTPS status.
The three types of session entrances share components and scope models, and do not copy the Desktop-specific session tree.

The opening locations of web page URL and local development URL are set separately; keep the explicit "Open in system browser".
Handles HTTP(S) via centralized link intent routing, without directly changing the main UI's navigation restrictions to allow arbitrary pages.
Restoration only restores approved tab metadata and pages, but does not restore pending actions or operation leases.

Exports: Covered by Shared Web E2E and Electron Acceptance. Users enter the corresponding page from three types of conversation links, which can be split screen,
Switching, return and recovery; workspace switching does not cross pages and old generation commands are invalid; the login state is only in the corresponding profile
Persistence; Dialogs, approvals, and menus will not be obscured or penetrated by web pages. `1440x960` and `1280x800`, Chinese and English,
Light and dark themes, focus, zoom and overflow have screenshots/interaction evidence. Windows and installation packages are still release gates.

### M3 — Page comments and code modification feedback (source implementation completed)

Depends on M2. First implement single element and rectangular area annotation, save user text, origin/URL, tab/document
revision, frame/element anchor point, viewport/zoom, selection screenshot and source attribution; main UI editing comments,
The page side is only responsible for hits and restricted highlighting. Learn from the reverse package's page runtime and comment model split.

Submit annotations into existing Composer/message attachment and artifact paths. Page fragments are explicitly marked as untrusted references,
User text is reserved for independent user intent. After the page changes, the positioning fails and the invalid state is displayed, and the old coordinates are not automatically clicked.
Screenshots support inclusion/exclusion and area cropping; Agent input is paused during annotation editing.

Export: Element and area selection, comments, and JPEG attachments enter existing drafts of three types of sessions, and page side references are explicitly marked as
Not credible. Native input is intercepted before web page events, and selection will not trigger page clicks; element removal, scrolling, zooming,
Navigation and document changes return available/stale. The re-inspection of the real model after modifying the code based on the annotations still requires an on-site model.
With target repository evidence; multi-select and Canvas depth anchors are not currently supported.

### M4 — History, downloads, browsing data and permission settings (source implementation completed)

Relies on M1's permission model and M2's profile/workspace model; can be advanced independently of M3's advanced anchors.

- Built-in profile history retrieval, reopening, and cleaning by item/time range; user browsing history and Agent are allowed to read
  The history is processed separately, and the entire history is not inserted into the model context by default.
- Download location, ask before saving, task progress, cancellation, failure, completion record and system folder opening; file name
  Verification, path ownership, coverage confirmation and execution file processing are defined separately. Downloading files is not performed automatically.
- Browsing/downloading exceptions and website camera, microphone and other device authorization by origin; unknown permissions are denied by default.
  "Use website device" and "Agent read device data" do not share a permission switch.
- When clearing cookies, cache, site storage and history, first display profile, scope and possible logout results,
  Executed after user confirmation. Prevent conflicting operations during cleanup and invalidate related refs/leases when complete.

Exports: Default policy, website exceptions, undo, restart recovery, download completion/cancellation, bookmark preview import, extension loading/unloading
and clean existing native/daemon tests; cleaning the current profile does not affect the Ling main UI, independent profile code and
Electron tests cover other workspaces. Real daemon site deny/revoke mid-dispatch, Windows and
The on-site evidence of the signature package still needs to be completed.

### M5 - Debugging, website tools and browser supporting functions (standard runtime source implementation has been completed)

Depends on the corresponding boundaries of M1–M4, which are delivered separately according to the table below; if any item fails, it cannot be displayed as a supported switch.

| Work Packages | Deliverables and Boundaries | Exit Conditions |
| --- | --- | --- |
| CDP debugging | Bounded console/error/network/performance read; tab-scoped CDP native Allow once, deny sensitive fields and cookie methods; do not commit the results to complete desensitization | macOS real error site, Performance, deny cookie and detach passed; Windows/signature package still needs to be accepted |
| WebMCP | Use `document.modelContext` by exposing `enableBlinkFeatures: "WebMCP"`; the number of tools, schema, parameters, and results are bounded, toolchange/navigation/takeover/cancel invalidation, reuse MCP approval | Electron 45.3.1 / Chromium 156 Real test site discovery, calling, schema rejection and logout have passed; other Chromium shows unavailable, does not treat flag as a universal capability |
| profile import | Chromium bookmarks JSON preview, HTTP(S) select import and bounded failure handling | No reading from unauthorized sources, no browser secrets passed into the model; no commitment to normal Electron support Codex private importer |
| Password and contact information | Independently designed OS keystore/user unlocking and manual auto-filling; support manual login and existing login state first | The original password does not enter the model, general IPC, logs or evidence; the management UI will be opened only after actual testing of each OS |
| Extension management | User selection of the current profile unpacked MV3 directory, manifest preview, native confirmation, load/unload | Declared support based on actual compatibility matrix, does not assume full Chrome Web Store compatibility; variable directories will not be automatically loaded upon restart |
| Verification code and login handover | Stop automatic operation, user takeover, and re-snapshot and restore after completion | Do not loop input or submission due to failure; the automatic verification code option requires another available execution backend to be implemented |

### M6 — Independent browser settings page (source code implementation)

[Settings concept diagram](../../prototypes/settings-storage-browser/03-browser-permissions.png)
Put "Browser" in the "Device" group of Ling's full-screen settings to manage only the built-in browser. External Chrome plug-ins retained
own profile, permissions and entrance. Web clients without desktop browser capabilities do not expose native management operations.

**Current Bounds:**`DesktopBrowserPolicy` There is already persistent `defaults` and per-origin rules.
History, downloads, cleanup, and device permissions belong to the Desktop profile; centralized Settings use a separate workspace level
Manage IPC without forging session scope calls `getState`/`act`. The web client does not display the native management portal.

| Regions | Product & Data Contracts |
| --- | --- |
| Workspace | The top shows the current workspace. Policy and native profiles are isolated according to the canonical workspace identity; in-flight reading and drafting are canceled when switching. Workspace switching is handled by the application's existing selection process. |
| Default Rules | Browsing, downloading, and agent reading history are initially "Asked Every time." New persistent `defaults`, old `{rules: []}` is read as safe default. "Allow" of website rules only relaxes the restrictions of this layer and cannot bypass MCP binding, upper-layer Deny, approval or sensitive action protection. |
| Website Tools | Off by default. The origin rule can override the default value, but it still needs to have WebMCP capabilities at runtime and be approved by the tool; if it is not available at runtime, it will be displayed as unavailable and no available switch will be given. |
| Single site | Input normalized to exact HTTP(S) origin, including protocol and port. Rules override the complete default combination for that origin; add/edit in the details panel on the right, save or reset explicitly. Duplicate, invalid and exceeded origins will report errors in the form; cross-origin navigation will be re-evaluated. |
| Browser data | History, download preferences, device permissions, and selective cleanup are accessed through new workspace-level Desktop management capabilities. Show profile and possible logout consequences before clearing cookies/site data; files in the download directory are not counted in Ling device storage. |
| Advanced CDP | `fullCdp` is configured only by origin and is closed and collapsed by default. Each command is still confirmed by the native Allow once pop-up window, and the global approval-free switch is not added. |

Implementation proceeds according to the following boundaries:

1. **Contracts and Persistence:**Extensions
   Default and valid rule evaluation of `packages/contracts/src/desktop-browser-policy.ts`,
   Keep old records readable and do not force writeback on reads. Core/daemon's workspace settings resolve the sync extension.
   The decision-making sequence is fixed as "Upper-layer Deny → Website Restriction → Existing MCP Approval"; the website Allow itself does not dispatch actions.
2. **Desktop Management Interface:**In `apps/desktop/main/browser/` and
   `apps/desktop/shared/browser-capabilities.ts` adds typed workspace level state/action,
   Reuse `BrowserManagement` data owner. Verify main window sender and workspace identity; open only
   Management actions such as history/data/download preferences/device permissions do not open tab control, page content, etc. through this interface.
   Credentials or arbitrary file path.
3. **Setting interface:** Press Desktop capability to display in `settings-shell-model.ts`
   Browser item, create page in `apps/web/src/features/settings/`, and
   `BrowserSitePolicyPanel` Shared form and state models. The session sidebar retains the shortcut entry, reading and writing are the same
   Workspace policies and native data; the settings page does not hide browser tabs.
4. **Status and revocation:**Default rules and single-site rules each have independent busy/error. Loading failed, retaining last result but
   Indicates that it is expired and cannot be rendered into an editable success default value. Return to current defaults after deleting site rules.
   When revocation affects subsequent dispatches, the old tool lease/ref must be invalidated.
5. **Design system:**Reuse and share `Select`, `Switch`, `DataRow`, `Button` and details
   Sheet; the content on the right side of the light and dark theme remains solid color. The CDP risk description is briefly displayed on the main interface, and details are expanded as needed.

Acceptance overwrites old policy reading, default/site priority, rejection after revocation, tool approval still takes effect after site Allow,
Cross-origin jump, WebMCP is not available, CDP native confirmation, profile isolation, enter settings when chat is not opened,
And cleaning browser data does not affect the main Ling UI or other workspaces. Run Contracts, Core/daemon, and
Desktop IPC/runtime and Web Settings E2E and type checking; use controlled local sites on macOS, Windows
Make real Desktop interactions and screenshots. Acceptance of existing macOS source code for M0–M5 does not prove acceptance of M6 or packaged versions.

## 7. Verification and Delivery Gate

Only relevant tests and owning package verifications are run at each stage; if they fail or new risks are added, the scope will be expanded. Add new module test
Prioritize TypeScript, while implementing runner discovery and test code typecheck, follow
[Testing Policy](../../../../CONTRIBUTING.md#testing-policy).

| Verification layer | Core scenario |
| --- | --- |
| Contracts/Core | Accurate parsing, size limit, scope/revision, policy priority, migration reopen, metadata desensitization |
| daemon | Unauthenticated requests, fake runtime, instance replacement, page changes before and after approval, deny/revoke, timeout/cancel, old results and unknown side effects are not replayed |
| Desktop runtime | profile isolation, window closing, renderer crash, subscription release, view detach/attach, focus and manual takeover |
| Web page behavior | HTTP(S)/loopback, cross-origin redirect/popup, SPA, frame boundary, dynamic DOM, password/file input, download |
| UI | Channel/normal conversation/private chat, Browser evidence and interactive page responsibilities, Chinese and English/light and dark, split screen resize, popup level and keyboard operations |
| End-to-end | Real local site operations and screenshots; annotate to code modification and then re-verify; maintain login status, download cleanup, daemon/Desktop restart respectively |
| Platform and release | macOS arm64 and Windows x64 run desktop processes separately; resource packaging, signing/upgrading and clean machine inspection are performed according to the existing release contract |

Electron GUI acceptance uses local controllable sites to avoid sending or deleting data to real third-party accounts.
Document actual platforms, versions, and results; mocks, type checks, or build passes do not replace desktop interaction, dual platforms, or release acceptance.

Synchronous updates at each stage follow [Desktop Shell](../desktop-shell.md),
the relevant boundaries in [Chrome Browser](../../integrations/chrome-browser-built-in-plugin.md),
[Ling Web Tools](../../platform/ling-web-tools.md), and [Implementation Status](../../governance/implementation-status.md),
Mark implementation, testing, platform acceptance and release status respectively. Completed plans are closed according to design catalog retention rules.

## 8. Recommended execution sequence and matters to be verified

Key path: `M0 → M1 → M2 → M3`; `M2 → M4 → M5`, independent Settings
The portal advances as M6 on top of existing profiles and strategies. Source code, contracts, and macOS arm64 for M0–M5
Controlled site evidence belongs to the existing baseline; M6 default rule editing and workspace-level management interfaces have been implemented,
Real Desktop interaction, dual platforms and installation packages are still pending acceptance.
The original tool naming, independent workspace profile and runtime protocol remain constrained. Release still requires real models,
Windows, signature/installation package and CI evidence; unaccepted settings switches will not be displayed as available in advance.

Subsequent delivery still requires the following evidence:

1. Windows native view's popup, focus, and layout, as well as dual-platform installation package behavior.
2. Signature Desktop with complete acceptance of authentication, generation, cancellation and unknown side effects in real model scenarios.
3. Evidence of website deny/revoke, cross-scope download and cancellation anomalies before and after real daemon distribution.
4. Compatibility matrix of M5 capabilities in target installations and other Chromium versions; currently macOS Electron 45.3.1
   The positive evidence for WebMCP does not mean that the experimental API is available on all platforms.

The schedule is determined by the stage exit and owner capacity. The static reference source code is not regarded as the development completion volume that can be directly reused.
Calendar duration is not promised accordingly. Implementation starts with an isolated workspace, retaining existing uncommitted work; the plan itself
Online deployment, external publishing, account operations or data cleaning are not authorized.
