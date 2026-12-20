# Ling App Server 与开发工作流实施计划

- **状态** App Server 本机传输、Turn 控制与恢复、Verify、Federation 和 Agent Operating Model 的工作项协作能力已在 PR #761 合并到 `main`，并完成定向验收。下文按当前证据记录实现结果、外部验收和仍需发布准入的边界。
- **维护者** Contracts、Daemon、Runtime、API Client、CLI 与开发工具维护者
- **核对基线** `origin/main@15ae544c2273ba55adcc84cee554e36af5c8f6c8`，PR #761 已合入 `main`
- **类型** 开发准备、依赖顺序和验收计划
- **合同** [产品与架构设计](../ling-app-server.md) · [详细设计](../ling-app-server-detailed-design.md)
- **代码与测试锚点** [Daemon RPC](../../../../packages/daemon/src/server/rpc.ts) · [控制面往返测试](../../../../packages/daemon/test/control-plane-api.test.mjs) · [会话受理收据](../../../../packages/daemon/test/conversation-submission-receipts.test.mjs) · [框架验收](ling-framework-complementary-implementation-plan.md)

## 当前实现证据

当前支持回环 WebSocket、stdio JSONL、私有 Unix socket 和 TypeScript 客户端。CLI 的 `app-server probe|stdio|listen|mcp` 复用同一连接，使用 `server/capabilities` 确认当前连接的方法，支持范围随 Daemon 认证和已有能力变化。CLI 还提供 `app-server instructions-init`、`app-server verify` 和 `app-server verify-status`，用于预览项目约定、按当前候选创建验证计划和读取持久验证结果。上一版的 HTTP/SSE 与 `/rpc/stream` 沿用原入口。只有持 Daemon bearer 的客户端可提交 Run 审批和提问答案、启动 Verify 或 Review，以及触发满足 conformance 的只读外部 Runner 派发。连接按工作区绑定。未登记的检查显示 `blocked`。`thread/snapshot` 返回当前 Turn、Run、Goal、待决审批/提问和持久游标，`context/inspect` 返回已封存的上下文与项目规则清单。App Server 还提供受工作区、Thread 或 Work Item 归属约束的 `artifact/read`，以及 `model/list` 和 `skill/read` 只读能力。

实现分支已经把协议合同、WebSocket 协商、Thread/Turn 生命周期、Work Item 控制与证据、开发工作流入口、协作记录、审议触发策略、外部 Agent 注册与任务受理接入同一个 App Server RPC。协作记录复用 Work Item 证据板的持久 CAS 与幂等边界，外部 Agent 任务在派发前核对 Work Item 当前 revision 和 control state。接受的 Plan 可原子绑定到 Workflow，阶段读取和阶段事件复用 Workflow 的实际步骤与结果。绑定后旧的会话接单、人工 claim 和 Workflow 直接启动都经过同一个 Work Item 控制闸门，暂停、依赖未完成、候选或 Plan 版本变化会停止新的派发。Device Work Item Bridge 持久化 graph/node、owner host、WorkUnit、Attempt 与 receipt 映射，提供 App Server read/bind/receipt 方法。未知设备结果进入工作项的待对账列表并阻止恢复派发。回执、控制状态和事件同事务提交。实际 Daemon 回归覆盖重启后恢复被拒、原 owner 对账以及显式恢复。SQLite 升级可从旧设备回执恢复控制状态。 [设备桥接回归](../../../../packages/daemon/test/app-server-device-bridge.test.ts)

已验证的关键回归包括 App Server WebSocket、stdio/Unix socket、MCP bridge、Work Item 控制与证据、协作记录回放、开发工作流服务、外部 Agent federation、配置的 Pi Runner 和 API Client。Verify plan/operation 和 Federation ledger 已接入工作区 SQLite 的 app_server_state，按来源工作区恢复，Daemon 重启后会把无法确认的 queued/running Verify 和外部 running task 标记为 unknown，要求原所有者重新核对。Verify 只接受默认或 Host 登记的配方，执行前后核对候选 digest。Host 登记的配方还绑定路径选择、独立 verifier source、coverage digest 和 producer refs，命令输出以有限大小保存并脱敏。重复 start/cancel 使用同一收据，取消会传递给实际检查进程。Work Item acceptance 通过同一 SQLite 事务写入 receipt、状态和 revision。外部任务在 Work Item revision/control、Runner external boundary、工具 conformance、只读工具范围和 admission fence 通过后调用已配置的真实 Adapter。注册、能力读取、任务接入、重连和取消均以请求工作区选择 federation ledger，重复提交不重复派发，Adapter 失败、取消未确认和断线重启均保留 unknown。普通 `turn/start` 通过同一会话受理、准备快照和 Run 入口，`submission/read` 与 `turn/resume` 可在重连后读取原收据，已准备但尚未派发的 Turn 通过原请求恢复同一 Turn。停止的 Turn 在实际执行和效果收敛后，可用明确的恢复键受理后继 Turn。用户提问由 Host 事务产生 `pending` 事件，认证客户端从线程快照取得短期 authority，通过 `input/respond` 复用公共解析、权限和版本 CAS，答复事件在重启后按原身份回放，已结束的问题不会再次要求应答。项目规则在准备快照时按路径读取并封存 digest，`instructions/init` 只在预览版本仍匹配且目标未被占用时原子写入。Review 先捕获候选两次，再读取基线的 `Code Review Rules` 和显式 `REVIEW.md`，规则与发现项处置由同一候选和幂等收据约束。App Server 的 operator 写操作要求认证凭据，能力与方法表只公布当前连接可用的实现。已用本机安装的 Codex App Server 通过 MCP bridge 创建 Ling Thread、提交配置 Pi Runner Turn，并从 Ling 游标恢复 Turn 事件。平台和兼容证据随 PR 检查及发行矩阵记录。

2026-12-14，源码候选 `27fbd03f7` 在 Node 24.22.1 和 Codex CLI 0.177.4 下通过 [App Server 发行验收](../../../../packages/daemon/test/app-server-release-acceptance.test.ts) 的全部 77 项，失败和跳过均为零。74 项在候选构建上运行，另三项分别使用 `v0.6.1`、`05cb86a41` 和 `1fcf920b3` 的独立构建，验证旧客户端和 Thread 恢复、协议切换及 SQLite 回退。双端协作用例启动本机已安装的 Codex。模型和 GitHub 请求使用受控响应。

早期实现分支的 App Server 兼容矩阵通过 75 项，Framework Assurance 离线套件通过 `133 passed / 0 failed`，Core 全套通过 `6805 passed / 0 failed / 0 skipped`。

真实 Provider 试点使用 CPA loopback 的 `gpt-5.6-terra` 完成一次只读 Ling App Server Turn，确认 `AGENTS.md` 项目规则来源、`item/delta`、`item/completed`、`turn/completed`、Run/Turn `succeeded`，并在 Daemon 重启后以 `replayed: true` 读回同一结果。2026-12-02，在独立 Git 工作区的单文件试点中，同一型号的 Provider 通过 Pi 的 `edit` 修正了 Windows 参考 ZIP 的字节数。独立读取验证了完整文件内容。两次模型请求成功，合计 1917 个输入 token、96 个输出 token。Daemon 重启后重送原幂等键，返回同一 Run 和 Turn，额外模型请求为零。该次试点仅对模型开放 `edit`，网关在本地拦下了四次超出预算的请求。

同一持久 Thread 还使用本机 MLX 的 Qwen3.5-0.8B 进行了 F2 验证。实际 Codex Host 的浏览器视图连接本机 Codex CLI 与 Ling Daemon。在延迟交付模型响应的窗口内，从视图为运行中的 Ling Turn 排队消息，后继 Run 成功。另一次运行从视图中断，SDK、重启后的 Daemon 和重新连接的视图均读到同一取消结果。三个本机推理请求均成功。另一次双端试验经 oMLX 的 Responses API 运行真实 Codex Turn。Host 选取 Ling 的持久事件追加到该 Turn，随后发给模型的请求含该事件，Codex 和 Ling 两端均完成。Host 重启后重放同指令返回原回执，额外模型请求为零。

2026-12-12，本机使用回环 SSE Provider 验证隔离工作流的预算路径。源码 Daemon 在原 Attempt 下记录两次测量用量，合计 50 token。文件写入经批准后在隔离工作树完成，目标仓库随后经单独批准应用，Host 状态为 `ready-for-trial-review`。费用上限不足时，请求到达 Provider 的次数为零。 [隔离工作流预算测试](../../../../packages/daemon/test/workflow-isolated-provider-budget.test.ts)

2026-12-13，同一工作流经 CPA 调用 `gpt-6.1-terra`。试点限定两次模型请求、一次合成文件写入，Host 预算为 0.03 美元。模型调用 `write`，写入批准后才修改隔离工作树，集成获批后从目标仓库读到 `owned.txt` 的完整内容 `approved`。两次 CPA 流式响应共报告 2,265 个输入 token（含 1,024 个缓存命中）和 28 个输出 token。Host 按冻结的参考费率逐次核算。Daemon 重启后读回同一对用量记录、已应用的写入和 `ready-for-trial-review` 状态，额外模型请求为零。同一费率配置下将预算降至 1 微美元，Host 在派发前返回 `delegation.budget_exhausted`，网关收到零次请求，目标文件仍为原值。0.001433 美元是 Host 的预算核算值，实际计费由 CPA 上游确定。 [试点参考费率](https://github.com/BerriAI/litellm/blob/343ab6a568a4d18fea10dcbc9dceedcc00d31f91/model_prices_and_context_window.json)

CPA 写入回执记录的 Git HEAD 是 `f6227a532`，运行时包含尚未提交的改动。五份源码、测试和脚本摘要均匹配 `7ba2ee63d`、`cb5e711e7`、`1c895de9c` 和 `1288663c8`。三份编译模块的摘要也与后三版的本地构建一致。真实 CPA 写入发生在 12 月 13 日的隔离工作区。

2026-12-17，分别从 `1c895de9c` 和 `1288663c8` 的 macOS ZIP 中提取 `app.asar` 内的 Daemon，与各自源码在内存中打包的结果逐字节比较。每版构建图均覆盖 1,887 份 Git 文件和 57 份固定摘要的语言文件。写入回执对应的 Run 编排、委派存储和验收证据三个 TypeScript 模块均进入包内代码，输入摘要与回执一致。每个候选与对应重建产物的差异都限于受限命令与 Office 的两条原生构建记录。两条记录分别与包内清单、原生源码及签名前二进制摘要一致。两版均未重新调用 CPA。此核对只验证代码来源，真实源码试点仍需单独授权。

2026-12-16 验证了 `1c895de9c` 的 macOS ZIP。12 月 17 日又验证了与 `1288663c8` ZIP 清单一致的展开应用。两版均使用受控 Provider，通过 14 项[打包连续性检查](../../../../apps/desktop/tests/run-packaged-continuity-smoke.mjs)。每版首次注入迁移失败时，Daemon 和应用均以 1 退出，随后七次启动均正常退出。`1c895de9c` 在故障退出时还记录了任务延续服务请求失败。SSE 重连和 Daemon 重启后只有一条用户消息和一份终态报告，两个工作区的 SQLite 完整性与外键检查均通过。安全检查点获批后完成写入。缺少检查点与副作用未确认分别返回 `runtime_interrupted_no_checkpoint` 和 `approval_resume_effect_unknown`。越过 30 秒延迟写入窗口后，两项中断操作仍未生成目标文件。

GitHub 真实验收使用 `ling-stack-org/ling-delivery-acceptance-20261123`。PR #3 已合并为 commit `68216b68bc346aac735af22acb60d3df30623ebb`，其 `fixture-head`、`fixture-integration` 和 Ling Delivery Acceptance Gate 均成功，具体 provider 记录保存在受控验收 artifact。PR #2 的上一轮队列尝试生成 merge-group commit `fc37f2bf533c91feceadf577915c2b946b7a1cf1`，fixture integration 成功，但队列 Bot 在 Gate 写入前将条目移出，未发生合并。2026-11-29 使用已授权的测试仓库 App 重新提交同一 receipt，App Server 返回 `unknown`，Daemon 重启读回仍为 `unknown`；随后只读核对显示 `isMergeQueueEnabled=true`、`isInMergeQueue=false`、无 `stackEntry`/`mergeQueueEntry`，且没有新增入队事件。这次重入仍缺少队列受理或最终合并的证据，不能将回执标记为 `enqueued` 或 `delivered`。

2026-12-12 复核仓库规则，合并队列等待检查的上限为 5 分钟。PR #2 在 2026-11-29 17:17:58 UTC 被队列移除，`fc37f2bf5` 的必需 Gate 到 17:20:28 UTC 才报告成功。测试仓库的 `delivery.yml` 只运行两项 fixture 检查。必需的 Gate 来自独立 GitHub App `5938749`，当前应用没有订阅事件。复验主动入队需要该 App 在队列时限内为本次合并组写入检查。 [真实验收 PR](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/pull/2)

### 项目约定与验证

- 内置 `init-project-instructions` 和 `verify-current-changes` 技能通过 CLI 预览项目约定、捕获候选、生成计划、启动检查并读取状态。应用初始化草稿需要当前预览 revision 和 operator 授权。
- 工作区设置可以显式登记仓库内的 `CLAUDE.md` 和带 `paths` frontmatter 的 `.claude/rules/*.md`。Host 在 Turn 准备时按目标路径读取并封存 digest，运行中同样要求规则先呈现给模型，再允许写入。
- `changes/read` 以候选 digest 分页返回受限 diff 和排除原因。`changes/apply/preview` 与 `changes/apply` 复用 Turn 的不可变变更快照、工作区 fence、幂等收据和重启恢复，候选或工作区漂移会拒绝旧预览。
- 候选 hunk 可从一个托管工作树转移到同仓库的另一个托管工作树。Daemon 验收覆盖选中部分修改、创建和删除文件、目标无关 WIP、目标候选漂移，以及写入后回执提交失败再重启的对账。
- 普通 Pi 会话进入新目录时可发现并封存逐级项目规则。验收验证首次写入等待模型收到子目录规则、第二次写入生效，以及重启后从 Thread 游标读取原规则凭据。
- Host 登记的 Verify 配方可以选择受影响路径，并把独立 verifier source 的摘要、coverage 和 producer refs 封存到每个检查结果。 App Server 的 Verify Schema 描述计划中的检查、操作状态、尝试和执行证据，客户端可验证取消回执和独立检查来源。
- 复核工作台的「验证」页使用和 App Server 相同的 Verify operation。浏览器验收在隔离仓库中从 Web 触发已登记的 Chromium 检查，读取实际断言输出，刷新后恢复原结果并显示候选漂移。
- Goal 的 `verification_passed` 条件要求同一 Thread 的已完成 Verify operation、当前候选摘要、匹配的 verifier basis、coverage 和 producer refs。候选漂移、检查来源漂移、缺少独立证据和过期的接受版本都会阻止完成。
- 工作项 Review 在捕获候选后核对 Work Item、接受的 Plan 修订和控制代次，并在 assessment 事务中封存该归属。真实 Daemon 回归覆盖工作项不匹配、旧 Plan、暂停期间拒绝新 Review，以及重启后重读原审查和发现项处置回执。
- 认证 MCP bridge 根据可用 App Server 方法提供 Verify 计划、执行、查询和取消，以及 Review 启动、查询和发现项处置。实际回归从 MCP 与 WebSocket 并发提交相同候选，核对同一操作回执、一次执行，以及重启后通过 App Server 复用原结果。
- App Server 可以为已绑定的频道或队友会话创建、刷新和归档托管工作树。归档按检视过的候选和目录身份校验，恢复日志保留同一预览请求的归档快照。
- 普通会话可从最新已收敛的 Turn 封存 Handoff。接手保留 Goal ID、累计用量、预算和监督状态。回归覆盖转移 Goal 后、受理子会话 Turn 前失败，重启后复用转移回执并派发一次。候选、Goal 或计划变化时需要更新 Handoff。
- App Server operator grant 支持 workspace、Thread 和 Work Item 范围，按 scope 分开观察、控制、审批和答复权限。grant 的 revision、过期和撤销参与握手、请求和推送路径。
- CLI 和 TypeScript client 可以直接进入上述流程。Daemon 重启、重复请求、取消未确认和未知配方仍保持已有的持久回执语义。
- MCP bridge 暴露 Work Item 阶段、协作记录、受限 artifact range、模型清单和 Skill 读取。artifact 元数据去除内容摘要，正文只能按授权的 Thread/Work Item/Run 归属读取，并受单次范围上限约束。
- Plan 转 Workflow 时可指定稳定的 `stageId`、`dependsOnStageIds`、`requiredDecision` 和 `requiredTools`。接受事务将阶段依赖映射到真实步骤。循环、缺失的前置阶段、无效选项和未知工具会拒绝转换。Runner 准入仍按频道和当前参与者权限检查工具。
- 接受绑定计划的后继 Workflow 后，旧 Workflow 停止新阶段和工具准入，后继 Workflow 等待重新绑定。操作方暂停工作项并核对旧 Run、Host 效果和租约收敛后，用 `workItem/workflow/bind` 的 `previousWorkflowId` 提交绑定。重启和并发重发复用绑定回执，原计划和阶段记录保留 Workflow ID。恢复工作项后，新 Workflow 使用自己的派发记录。
- Work Board 与 App Server 使用同一套阶段、简报、阻塞和运行证据投影。阶段简报的来源是已提交的步骤状态迁移。看板支持分页与重试，并随 `work_items` 事件刷新。
- 声明了裁决条件的步骤等待该 Work Item、已接受 Plan 和步骤的裁决回执。计划可指定独立的投票阶段与法定人数，也可在前置阶段完成时自动开启审议。Workflow 按原阶段负责人执行投票，各投票 Run 的工具列表为空。Host 把选票保存在所属 Attempt 的私有回执中，公开 Run 事件提供运行进度。投票阶段全部结束后，Host 按成功 Attempt 汇总票数。协调者可以在裁决前查看票数和是否平票，裁决收据保留统计结果。回归覆盖半数运行完成时的公开事件、平票后的人工裁决、重启和派发一次。独立 QA 仍按自己的前置条件执行。
- 浏览器连接真实 Daemon 时，Work Board 在 P02 上显示工程与 QA 的平票。裁决后通过现有 Control Plane 推送刷新同一详情，呈现选项、裁决依据和执行结果。
- 计划可用 `handoffFromStageIds` 要求接收方先验收上游 Workflow 的结果包。工作看板、App Server、SDK 和 MCP 按当前计划、两个阶段版本及 Work Item revision 接受或退回。并发 HTTP/RPC 提交与重启复用同一回执。Chromium 通过真实 Daemon 接受 QA 交接并退回另一条评审交接。Daemon 在接受和下游准入时核对所提供的 Git 候选摘要和当前参与人。联合回归覆盖 Git 漂移、接手人被停用、恢复权限后只派发一次，以及原负责人不可用时通过后继计划改派并引用已验收的上游产物。
- `workItem/plan/change/request` 按已接受的阶段依赖生成准入暂停范围，`workItem/plan/change/withdraw` 可释放这一项暂停。暂停、回执和事件一起提交。联合回归覆盖 P01 改动暂停下游阶段，P02 改动期间 QA 可完成交接，重启后恢复原暂停，以及后继 Workflow 绑定时按确认的变更 ID 解除暂停。
- 绑定已接受的后继 Workflow 时，`retainStageResults` 可显式引用已收敛的独立阶段产物。后继阶段收到来源版本和原产物摘要，可打开所属 Run 的产物，仍按自己的当前验收依据核对结果。回归覆盖原 Run 只启动一次、接手前的过期引用、重复绑定和实际 Pi 输入。
- 绑定后继 Workflow 也可通过 `retainStageExecutions` 接管尚未收敛的独立阶段。源 Run 继续由原 Attempt 和原计划负责，后继阶段在其完成前保持 `work_item_retained_stage_pending`，完成后只接收原 Run 的新结果包。控制闸门允许该 Run 收尾，同时阻止受影响旧阶段和后继阶段重复派发。重启、错误来源、过期引用和实际结果投递均有回归。
- 被退回的交接保留原回执。修复后必须用新的源修订、当前候选和独立可信 Verify 证据创建子交接，原阶段和接收阶段仍按各自版本与权限核对。没有新的有效证据时接受会返回 `work_item_handoff_verification_required`，重启和重复提交复用同一修复回执。
- `workItem/message/send` 支持向当前已接受计划的一项待执行阶段发送定向消息。重启后，Workflow 把原消息回执和正文交给对应参与者的 Pi 输入。其他阶段的模型输入及限域观察者的读接口不会收到正文。
- `workItem/stage/read` 为可接收消息的活跃 Pi 阶段返回 Run 和 Attempt。操作方按这组身份提交定向消息，Daemon 在下一次模型输入准入保存收据。联合回归核对实际 Provider 请求、过期目标、暂停后的未送达状态、后继 Plan 的输入隔离和重启回放。
- 协调者可在两项待执行阶段之间记录同级问答。提问只暂停等待答复的阶段。显式启用阶段结果答复时，Daemon 核对接手人、封存输入和成功结果包，以该 Agent 的原 Run 为答复来源。后继计划绑定且工作项仍暂停时，协调者可把有版本的未答问题交给新计划中的接手人。迟到和旧计划答复留在原问题记录。联合回归核对重启后的回执，并验证只有当前问题的适用答复才释放阶段等待。
- 操作方通过 SDK 为已绑定工作项的活跃 Pi 阶段签发 Run/Attempt grant。持有该 grant 的阶段客户端可以发问、作为指定答复方回答、发送定向消息并读取自己的协作回执。受支持的 Pi 阶段自动加载 `work_item_coordination`，以其当前 Run/Attempt 查看阶段、发送消息、提问和答复。Daemon 在 SQLite 写事务核对当前归属，Run 的效果账本校验已提交的工具回执。两个并行只读阶段的联合回归验证模型可直接交换消息和问答，重启后可读取原回执，对应阶段保留可核对的执行归属。 [App Server 验收测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)
- `workItem/create` 可按原生 ID 显式挂接现有频道 Task 或 AutomationRun。Host 从原执行记录确认归属和状态。并发提交及重启仍读取同一条 Work Item；原执行所有者持有开始、取消和恢复权限。验收中先运行一次 Automation，再从两个客户端挂接同一执行，Provider 总调用数为一次。
- 频道 Turn 可以按工作项 ID 和已观察版本提交普通补充。HTTP 和 SSE 使用同一份消息及证据回执。定向回归核对跨频道拒绝、过期版本回滚、同键并发提交、Work Item 事件和零 Run 派发。协调者可将选定内容定向投给当前阶段。两阶段联调核对了目标的下一次 Pi 输入、并行阶段的可见范围、原频道输入及投递回执的重放，以及实际 Run 计数。变更已接受范围时走计划变更入口。
- Work Item 下的 Workflow 按稳定阶段 ID 累计实际启动记录，在启动事务中检查工作项与阶段的重试额度。阶段读取返回已启动次数和剩余额度。回归使用原生 Run 历史验证耗尽后的重启仍拒绝重试，同时允许独立阶段首次运行。
- 阶段读取按 Work Item 和稳定阶段 ID 汇总已绑定 Workflow 的模型用量、工具调用、Run 数和耗时。Goal 按可核对的已发生用量限制下一阶段准入。已结束的 Run 缺少用量时返回 `work_item_goal_usage_unconfirmed`。真实 Daemon 回归覆盖用量未知、耗时上限，以及换 Plan、换 Agent、重启后继续使用同一预算。
- 相同阶段的结构化 Provider 故障和执行循环按原 Task 去重。阶段读取返回阻塞标识、原 Run、事件和当前恢复负责人。重复故障达到 Goal 阈值时只暂停受影响的阶段。回归覆盖改派后出现相同故障、重启恢复、独立阶段运行，以及相关计划变更获准后继续。阶段可在接受的 Plan 中声明可信 Verify 要求，`workItem/stage/recover` 只接受当前失败事件之后、匹配候选和 verifier basis 的通过回执，并以 Work Item 证据原子解除对应阻塞。回归覆盖验证前拒绝、候选漂移、并发重试、重启重放和恢复后继续派发。Review 证据仍按交接和交付各自的当前合同验收。
- 启用 Host delegation budget 的 Pi 阶段在向 Provider 发送请求前，使用同一 SQLite 事务核对工作项的 Goal 历史用量和在途预留。真实 Daemon 回归以 25,000 token 的共享上限运行两个并行阶段。首个调用预留 17,000 token，第二阶段在发出请求前拒绝并记录回执。首个调用实测消耗 30 token，重启仍可核对余量 24,970。缺少 Provider 用量回执时保留预留，重启后仍阻止新的阶段准入。其他 Runner 与未启用此 Host 能力的阶段按已有 Run 用量准入。
- Host 注册频道 Task 和 Automation 定义的接单策略后，同一事务保存原生执行、策略回执和适用的 Work Item。HTTP、App Server 和 MCP 使用同一份回执，建议由原 Task 或 Automation 所有者派发。联合回归通过 HTTP 和 SDK 并发确认一次调度建议，重启后执行原 AutomationRun 一次，并从 Work Item 订阅读取 Task 的实际派发状态。免打扰、并发、启动额度和暂停原因保存在原回执。显式复核复用原生执行 ID。
- 自动监控在免打扰、并发或启动额度限制期间保留原观察及 AutomationRun。持续匹配的观察在重新准入时关联原回执。真实 Daemon 回归覆盖多次轮询、重启和解除免打扰后只执行一次。
- 完成的工作项可用 `workItem/feedback/add` 提交经验审查。Daemon 核对当前 Work Item 和成功 Run 的归属，从 Run 采集有限证据，复用 Learning Review 的 Provider 预算和审查入口。受控验收从 P02 的实际读取证据生成 Memory 候选，重启后按原键找回同一任务。

| 工作包 | 已验证场景与证据边界 |
| --- | --- |
| A2/B1 会话恢复和事件 | `thread/resume` 从读快照取得当前 Turn 和事件游标。两个连接同时恢复已准备的 Turn 只启动一个 Run，并使用原来封存的项目规则。停止的 Turn 以原 Run 效果收敛和请求键为前提续接。订阅者可以接收普通 Pi Turn 的实时增量、结束通知和最终 Item 引用。App Server 的 Thread/Work Item 游标由持久存储代次、授权代次和目标签名，跨重启可复用，主体、工作区、目标或凭据变化返回 `snapshot_required`。SDK 在订阅确认时登记连接内的订阅 ID，紧接确认到达的回放也会推进下次重连的游标。 |
| C1 工作区绑定 | App Server 握手校验 Daemon 已授权的工作区，并固定解析后的路径。端到端回归验证越界握手返回 403，目录别名变化后连接继续使用原绑定。 |
| C2 认证 WSS | Host 可配置独立 TLS 监听器，只接受 App Server 上的 scoped grant。实际 TLS 回归覆盖证书校验、Host/Origin 范围、控制和推送、旧 RPC 路径隔离、另一个监听器撤销现有连接。CLI 使用受信证书和 Thread grant 完成 WSS 探测，并可按原样传入远端工作区路径。Codex 宿主持久绑定本地 checkout 和远端 Thread，重开时复用原 Codex Thread。 |
| O2 外部 Runner | 真实 Daemon 使用配置的 Codex Runner Adapter 调用回环模拟后端，核对协商、任务身份、工作区和只读工具范围。完成状态与 Adapter 事件在重启后可重放。未确认的取消保留 `unknown`，存储写入失败时从最后提交状态恢复。 |
| B2 在途输入 | `turn/queue` 将输入交给持久 Run intervention。前驱已记录执行结束及副作用收敛时，Daemon 可在重启后用同一收据启动后继 Turn。用配置 Pi Runner 核对实际投递一次、重连事件及新旧 Turn 的关联。`turn/interrupt` 可携带明确的重定向输入。`turn/steer` 在当前 Runner 无同 Turn 安全注入能力时返回 `steer_unsupported`。已安装的 Codex 通过 MCP 验证了快照、追加消息、Turn 恢复入口和事件读取。 |
| C2/F2 版本兼容 | 用 `v0.6.1@3fe77440e` 源码构建在 macOS 上创建 Thread、Turn、待决审批和游标，候选 Daemon 接手原 SQLite，旧 SDK 可读取 Thread 和处置后的审批。候选 SDK 向旧 `/rpc/stream` 尝试提交时，在协商阶段返回 `protocol_version_unsupported`。候选 Daemon 的 `/rpc/stream` 仅提供原有方法。测试覆盖 App Server 专属方法拒绝、旧客户端的 Run 启动和取消。候选 CLI probe 和本机 Codex MCP 已通过。v0.6.1 未提供 App Server 协议。发布安装包、远程连接及回退对账另行验收。 |
| E1 Verify 与用户输入恢复 | Verify 按幂等键在 SQLite 写事务内受理。两个连接同时提交复用原操作及其事件。取消受理与停止意图一起写入，重启后可按原键读取回执。`verify/status` 记录确认退出后的 `cancelled`。执行器无法确认停止时，返回 `unknown` 并附 `verification_cancellation_unconfirmed`。已绑定工作项的 Verify 状态和 Control Plane 事件同事务提交。用户提问的 authority、答案 CAS、投递收据和 `pending/answered/cancelled` 事件也在重启后保持同一请求身份。 |
| E2 交付前验收 | App Server 与 HTTP 使用同一套 Goal 验收解析和证据检查。实际 Pi Run 通过后，可用同 Thread 证据完成 Goal。Verify 结果用绑定当前候选的 `verification_passed` 条件完成 Goal，独立 verifier basis、coverage 和 producer refs 不匹配时会被拒绝。Review 已验证候选绑定、发现项处置和 freshness 持久化。`simplify/start` 与 `simplify/status` 支持只读简化审查及重启重放。`github_delivered` 要求当前已提交候选、同 Thread 与 Work Item、已接受的检查政策和 Host 重新核对的实际合并结果。 |
| O4 GitHub 证据核对 | 配置注册仓库、不可变仓库 ID 与分支政策。按 PR、实时 base、检查 App、冻结的 workflow 文件、实际测试对象和最近 attempt 核对证据。`changes/capture` 的 `scope: "head"` 提供已提交候选摘要，可以在本地有后续编辑时对账已经发生的合并。Goal 交付验收和队列准入仍核对干净的当前候选。队列响应丢失后先查原队列项。真实受保护仓库已验证 GitHub 原生合并队列和 Ling 对账。Schema 声明检查来源、受测提交、运行尝试和队列回执。 |
| O1/O8/O9 接单、控制和协作 | 工作项创建、控制、接单、证据和协作写入各自与对应事件同事务提交。真实 Daemon 回归从同一个受控 GitHub Issue 的两个入口归并 Work Item，在接单前订阅，接通 P01、独立 QA 与等待裁决的 P02。覆盖暂停、重启、裁决恢复与原步骤派发一次。按下方矩阵继续验收阶段交接、自动审议、停滞和联合界面。 |
| O7/O9 决策检查点 | `workItem/deliberation/evaluate` 在当前草案或 Workflow 阶段核对检查点、选项、证据和参与人。缺意图、事实或交接材料会给出澄清、Verify 或交接修复；有实质取舍时保存建议，操作方可通过 App Server、SDK 或 MCP 接受、裁决或取消。Verify／Review 的事实争议需引用同工作项、同 Plan 和同候选的实际 Verify 执行。开轮和裁决复核当前候选。联调覆盖 Plan Mode 建议、在途争议转 Verify、并发只开一轮、重启重放、限域读取，以及草案、证据或候选变化后的旧裁决失效。该入口产生供草案或当前阶段参考的决策记录。声明式 Workflow 仍按已接受的条件执行投票和派发。 |
| O8 阶段临时审议 | `workItem/deliberation/open` 的 `execution: "read_only_workflow"` 将轮次和独立 Workflow 一起受理。实际 Daemon 回归用两个客户端并发开启，由两名参与者各自提案和质疑。裁决引用已封存的输出。进展可订阅和重放，取消通过 Workflow 停止入口收尾。联调比较原 Workflow 和步骤记录，核对原计划归属，并拒绝使用仅所有者可见的材料启动参与者。 |
| O8 条件投票 | 临时轮次选择 `ballotMode: "when_unresolved"` 后，Daemon 用已封存的质疑结果判定是否开票。实际 Daemon 回归覆盖相同证据下直接汇总、仅在仍有取舍时开票、票未齐时隐藏明细与票数、两票平票、重启重放及有权裁决后继续。 |
| O8 自动受理 | Host 对指定工作区和频道启用 `auto_start` 后，受权协调者提交当前阶段检查点即可开启关联的只读 Workflow。受理按检查点、决定种类、重要性、角色、证据时效、冷却与预算核对。实际 Daemon 回归覆盖缺少预算时保留评估、尚有事实争议时返回 Verify、写回执失败时整笔回滚、两个客户端只开一轮、重启重读原证据，以及预算余量不足时第二个 Provider 请求被拦截。 |
| O8/O9 裁决回接 | 接受 Plan 时可为步骤登记 `requiredDecision.receiptSource: "checkpoint"` 和允许的选项。评估引用目标步骤、候选及映射到该选项的提案。裁决与适用性回执同时提交，原 Workflow 在派发前重查同一候选。真实 Daemon 回归覆盖回执写入中断后的事务回滚、并发复用、重启、候选漂移拒绝和原步骤只启动一次。 |
| O7 定时协调轮次 | 已配置的 Automation 在同一事务中写入终态回执、轮次和事件。实际调度器从重启前的时段恢复。故障注入验证提交失败不会留下回执或轮次。回执重放复用原轮次。截止后生成简报和关闭事件，暂停的工作项产生跳过回执。已暂停、禁用或归档的 Automation 在「立即运行」和时段受理入口均返回 `automation_not_runnable`，保留既有记录。无决定的检查点无需启动 Runner。 |
| O7/O9 阶段交接修复 | 源阶段修订更新后，已接受计划中的交接依赖仍保留原退回。真实 Daemon 回归覆盖省略退回回执、沿用旧候选或旧检查的拒绝，以及用当前结果包和可信检查并发接受。HTTP 与 App Server 返回同一接受回执，重启后复用退回与接受记录，QA 只启动一次。 |
| O7/O9 阶段停滞恢复 | 已接受的 Plan 可以为阶段指定可信 Verify 或绑定 Provider preset 的 Review 作为恢复证据。实际 Daemon 验收覆盖换人和重启后的同一阻塞、早于失败的 Review 或仍有打开项的 Review 被拒绝、两个连接复用同一恢复收据。重启后派发重新检查 Review 修订及当前候选。重开的发现项、候选漂移会阻止派发，补交当前候选的零发现项 Review 后可恢复。 |
| O1 首次会话派发 | `workItem/accept` 可选定主执行会话，接单和首发意图同事务保存。正常会话 Run 创建核对该意图并原子更新 Work Item。脚本化 Pi Provider 验证了重启、两个并发受理、暂停恢复、实际派发一次，以及当前绑定阻止删除会话。Codex MCP 已提供同一创建和受理入口。 |

源码兼容用例由 `LING_APP_SERVER_PREVIOUS_BUILD` 指向已构建的上一版源码目录。`LING_APP_SERVER_CODEX_EXECUTABLE` 指向已安装的 Codex。两项均使用隔离状态和回环服务，配置 Pi Runner 使用脚本化 Provider。 [发行验收测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

同协议切换用例由 `LING_APP_SERVER_BASELINE_BUILD` 指向已构建的 `main@05cb86a41`，涵盖 #747 已合并的 `ling-app-server/1`。候选 SDK、CLI、MCP 和 Codex 宿主连接该 Daemon，核对支持的工具、缺少所需能力时的拒绝和活跃 Turn 入队。切换到候选 Daemon 后，原 SDK、CLI 和 MCP 连接同一隔离工作区，重读待处理审批和旧游标，按原键读取一次派发的后继 Run。用例把旧 Daemon 停在跟进已入队、派发尚未发生的位置。真实 Codex 宿主部分使用 `LING_APP_SERVER_CODEX_EXECUTABLE`。 [协议切换验收](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

Schema 导出覆盖 143 个已登记方法，包含已实现方法的请求与成功回执，以及预留方法的不可用合同。实际 Daemon 回归覆盖旧版 Turn 权限输入、带签名的旧游标、归档会话的删除凭据、无 Run 的媒体产物及重启后保留的协作证据。扩展字段按同协议兼容规则保留。 [协议 Schema](../../../../packages/contracts/src/app-server-schema.ts) · [发行验收](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

Windows 源码验收使用独立的 GitHub Actions 作业，启动真实 CLI stdio 和受控 Daemon，在回环 WebSocket 上发起一个 Turn，用 stdio 接收终态，再重启 Daemon 并从原游标恢复事件。macOS 和 Linux 还验证私有 Unix socket 的连接与清理。CLI 的 `app-server schema` 导出方法、通知及服务端请求的合同。TypeScript 客户端用握手实例区分重连和 Daemon 重启。 [Windows 传输验收](../../../../.github/workflows/app-server-windows.yml)

已发布的 `v0.6.2-alpha.1@cf8f0b183` macOS arm64 开发包通过 DMG 摘要与 ad-hoc 签名校验。隔离安装后，Desktop 启动自有 Daemon、加载主窗口并正常退出。另一次包内 Daemon 与候选 `61c96ad9a` 的切换验证了 CLI 协商、原 Thread 与事件、旧游标续读，以及缺少 `workItem.device` 能力时拒绝新请求。同一发行的 Windows x64 报告记录了安装、同版本升级、启动、正常退出及卸载。正式签名候选的安装验收仍在发行矩阵。 [开发包](https://github.com/ling-stack-org/ling-stack/releases/tag/v0.6.2-alpha.1) · [Windows 安装报告](https://github.com/ling-stack-org/ling-stack/releases/download/v0.6.2-alpha.1/desktop-windows-x64-package-verification.json)

2026-12-02，`f518e8f25` 的 macOS arm64 开发 DMG 和 ZIP 通过应用内容和分发材料对照。以 DMG 隔离安装，Desktop 启动了自己的 Daemon，加载主窗口并正常退出。使用本机受控 Provider 的包内连续性套件 14 项通过，涵盖事件流断线重连、SQLite 记录及未知效果的重启恢复。默认包使用外部 Cua 配置。 [包大小与摘要](../../../release/desktop.md)

在 macOS arm64、Node 22.22.1 上，上一版 `3fe77440e` 和协议基线 `05cb86a41` 均从源码完成依赖构建，候选与两套历史构建在隔离工作区运行同一份 `app-server-release-acceptance.test.ts`。使用桌面版 Codex `0.171.0-alpha.13.2` 后，75 项测试全部通过（75 passed / 0 failed / 0 skipped），包含上一版 Thread/Approval 恢复、main→candidate 协议切换、真实 Codex 控制宿主、MCP 桥接、回退和联合工作流。该结果覆盖源码级兼容与本机宿主组合，外部签名安装、独立物理主机、GitHub App 主动入队和真实 Provider 试点仍按下方发布条件单独管理。

Ubuntu 24.04 ARM64 虚拟机的 Node 22.22.1 SDK 通过 TLS 1.3 连接同一物理机上的 macOS Daemon 候选 `0.6.2-alpha.1`。实测证书校验、在途用户答复、原游标与回执重读、独立审批凭据拒绝工具执行、撤权关闭 `1008` 和重连 `401`。Pi 使用受控 Provider。回归另验证答复派发后继 Run 后，重启并重发 `turn/start` 仍返回原 Run 和原回执，两个 Run 的归属及两次模型调用保持可核对。 [发行验收测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

工具审批的拒绝已提交而原 Run 仍在等待时，Daemon 关闭会等待原回调结算，并阻断该 Run 的后续调用。回归即刻重启，确认拒绝决定只记一次，原命令留下 `known_no_start` 回执，资源租约已释放，Provider 请求保持一次。另有回归验证尚待用户决定的审批可原样保留。 [发行验收测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts) · [待决审批回归](../../../../packages/daemon/test/approval-policy-run.test.mjs)

2026-12-02 在 macOS arm64、Node 24.22.1 上，产品版本为 `0.1.0` 的候选 `1d80c0beb` 通过 75 个不同的 App Server 发行验收用例。72 项常规用例与 3 项历史构建用例分开执行，均通过且无跳过。三项历史验收分别使用了下列独立构建。

| 历史构建 | 实际验证 |
| --- | --- |
| `v0.6.1@3fe77440e` | 候选接手旧 SQLite 后可恢复 Thread、Turn、Run、待决审批与游标。旧 SDK 能读回候选处理后的审批。该标签的根清单为 0.6.1，旧 CLI 和 Daemon 健康端点实报 0.4.0。 |
| `05cb86a41` | 同协议双向切换。候选 SDK、CLI、MCP 和已安装的 Codex `0.171.0-alpha.13.2` 连接历史 Daemon 并入队。换为候选 Daemon 后，历史客户端读回审批、续读旧游标，原键重放只产生一个后继 Run。 |
| `1fcf920b3` | 真实 Daemon 依次运行 0.6.1、0.1.0、0.6.1。恢复快照后，已撤销的凭据返回 HTTP 401，旧游标要求重新读取快照。独立恢复日志对账前的 Provider 调用为零，对账恢复原交付回执后，新授权产生一次调用。 |

测试使用隔离工作区、真实 SQLite 和受控回环 Provider。回退场景的 GitHub 响应由夹具提供。 [验收用例](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

G1 源码回退使用已具备独立恢复日志的 `1fcf920b3` 构建创建 SQLite 快照，切换到基于 `main@95ecee6fc` 的候选后记录交付和撤权，再恢复原构建和快照。对账前禁止新派发，撤销凭据和旧游标失效。GitHub 对账恢复原回执后，新的 Run 可以派发。此场景使用受控 GitHub 响应。通过 `LING_APP_SERVER_ROLLBACK_BUILD` 指向旧构建目录可复跑。 [跨构建回退测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

2026-12-02 的同机设备联调由合成 Modbus TCP 寄存器、执行读取的设备 Daemon 和 App Server 候选 `c9ace0314` 分别在独立进程中运行。设备侧从 `a983f38e5` 加当时未提交的工作快照隔离构建。owner 从站号 1、地址 13 读到 47626，将 attempt 与观测写入 SQLite。重启并重复提交后总线仍只有一次读取。验收客户端显式将 owner 的任务标识和观测映射至 App Server 的 `workItem/device/bind` 与 `workItem/device/receipt`。回执的 `resultRef` 等于 owner 的观测 ID，重放和 App Server 重启后均保持一致。设计规定由 Daemon operator 提交这两次调用。设备端投递队列的接收方写入目标设备宿主的日志。本次检查未发现将该队列回执自动写入 App Server 工作项的消费者。独立主机和实体设备仍待验收。 [操作模型](../../agents/ling-agent-operating-model-detailed-design.md)

2026-12-12 在同一台 Mac 的独立进程中，从 `a983f38e5` 及其 4,126 项工作区输入的隔离快照重新构建设备 Daemon。Device Fabric 图节点通过设备授权、调度和验证，以一次 Modbus TCP 读取得到合成寄存器的观测 ID。操作员将该观测和 owner Attempt 映射到 `f6227a532` App Server 的工作项，受限观察凭据通过独立 TLS WebSocket 收到设备回执事件。两个 Daemon 重启后，原设备图、Attempt 和回执均可读回，重复调度仍只有一次总线读取，回执重试复用原记录，事件重放返回同一 ID。独立物理主机、跨网络和真实设备仍待验收。

2026-12-14 在同一台 Mac 上安装 `f6227a532` 的 ZIP，使用同一个隔离配置目录，先后直接运行包内 Daemon 和由 Desktop 启动的 Daemon。通过 TLS 1.3 受限凭据观察合成设备回执，未知回执阻止恢复，对账后可恢复，重复提交复用回执。相同管理身份下重启能重放同一事件。切换到 Desktop 托管模式后，已签发的 grant 可读取原回执，旧游标要求重新读取快照。撤权关闭了活动连接，重启 Desktop 后重连仍返回 401。六个 Daemon 进程均正常退出。

该版本使用全局令牌时，Desktop 仅凭桥接令牌握手返回 401。单独提供全局令牌返回 403，同时提供两种令牌返回 200。源码回归覆盖了[本机操作员摘要](../ling-app-server-detailed-design.md#111-信任边界与授权语义)与桥接令牌分离、WSS 远端拒绝操作员、轮换后的旧游标失效和跨监听器撤权。

2026-12-14 验证了 `27fbd03f7`、`c117e11d0` 和 `cb5e711e7` 的 macOS ZIP，12 月 16 日又验证了 `1c895de9c`。四版 Desktop 各连续三次启动包内 Daemon。启用可选的 `localOperatorCredentialSha256`，全局令牌保持关闭。本机操作员通过直连回环管理 grant，远端 WSS 拒绝该操作员凭据。CLI 使用受限凭据经 TLS 1.3 连接，只能访问授权工作项，不能写入设备回执。重启后能重放同一事件。撤权使当前连接以 1008 关闭，再次启动后使用原凭据得到 401。

四个候选的打包应用分别与独立构建的 Device Fabric owner 在同一台 Mac 上联调。设备侧基于 `a983f38e5` 和包含未提交改动的隔离快照。前两版快照各有 4,126 项输入，`cb5e711e7` 和 `1c895de9c` 联调用的快照分别有 4,135 和 4,140 项输入。站号 1、地址 13 的合成 Modbus TCP 寄存器返回 47626。操作员从 owner 日志读取 Attempt 和观测 ID，显式登记工作项回执。两端重启后，重复调度复用原结果，总线累计读取一次。受限 WSS 观察者重放的事件 ID 与实时事件一致。随后在锁定的 owner 工作树上运行 18 项 receipt transport 测试，覆盖签名 peer envelope、断线重放、幂等、过期 route、撤销发送方和重启后的 FC03 durable readback。这组是本机回环 peer transport 证据，自动回传跨物理主机和实体设备仍待验证。

四版包内 Daemon 同时启用 Mobile Remote Gateway 和 App Server WSS 时，手机 SDK 使用软件 P-256 密钥完成配对和重连。撤权关闭活动连接，重启后再次认证仍返回 HTTP 403 `device_revoked`。手机管理凭据无法充当本机操作员，手机侧监听器也未开放管理撤权路由。另用设备开发分支的 4,140 项输入快照构建自托管 Ling Server 和手机 SDK，31 项本机检查通过，覆盖单次登记、信令、加密中继、丢失确认后的回执恢复及撤权。该服务独立运行。Desktop 候选的手机配对走本机 HTTPS 和 WSS，未使用 Ling Server 传输。 [手机接入设计](../../integrations/mobile-remote-access.md)

2026-12-17，`1288663c8` 在同一台 Mac 上复验了以下三条路径。

- Desktop 启动包内 Daemon，受限客户端通过 TLS 1.3 连接 App Server WSS。远端无法使用本机操作员凭据或写入设备回执。未知回执阻止恢复，显式对账后可继续，重复提交沿用同一回执。撤权关闭连接（1008），重启后原凭据返回 401。
- Device Fabric owner 从 `a983f38e5` 及未提交改动的 4,140 项输入快照独立构建。操作员依据日志显式登记合成 Modbus 读数 47626。两端重启后重复调度复用原结果，总线只读一次，WSS 重放事件 ID 与实时事件相同。自动回传、跨主机和实体设备仍待验证。
- 手机 SDK 使用软件 P-256 密钥，经电脑端 Ling Daemon 自带的 Remote Gateway 完成 HTTPS 配对和 WSS 重连。撤权关闭连接（4001），重启后仍返回 403。七项检查均通过，未接入实体手机或 Ling Server 中继。

### 受保护 GitHub 合并队列

源码验收覆盖 GitHub 返回 401 和 429 时用原键显式重试。恢复到入队前的 SQLite 快照后，Host 用独立日志确认拒绝并重建原回执。重试重新核对队列规则和干净候选。两个客户端并发提交只触发一次新 mutation。服务接受后丢失响应时，重复请求只对账，等原队列项出现后复用回执。 [发行验收测试](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

测试仓库的 `main` 使用活动规则集 `27867253`，要求合并队列，以及 GitHub Actions App `15368` 发布的两个必需检查。规则集没有绕过身份。候选 `99310081a` 在入队前记录了通过的 PR head 检查，合并组证据尚不可用，Goal 此时拒绝结案。GitHub 原生入队后，Daemon 把队列成员绑定到 base 和受测提交 `d6f96bd331502ec8417269009fc95682bc01991a`。实际合并提交与该提交一致。Daemon 重启后复用交付回执并完成 Goal。 [测试 PR](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/pull/1) · [head 检查](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/actions/runs/45093476859) · [队列检查](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/actions/runs/45094004869)

测试仓库未配置独立检查 App，Ling 主动入队返回 `github_queue_guard_unavailable`。第二个合成 PR 的两个 head 检查通过后，使用固定 head 调用直接合并，GitHub 返回 405 并要求经过合并队列。GitHub 原生入队后，该 PR 使用推进后的 base 生成合并组。运行器启动延迟导致队列以 `checks_timed_out` 移除该 PR，合并组检查随后通过。Daemon 重启后可读取历史队列回执，当前对账继续保留通过的 head 检查，将合并组证据标为 `merge_group_membership_unavailable`，并拒绝完成 Goal。 [直接合并校验 PR](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/pull/2) · [迟到的队列检查](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/actions/runs/45095947983)

2026-12-17 用 [Daemon 交付检查](../../../../packages/daemon/src/server/app-server-github-ci.ts)只读复核[测试仓库 PR #2](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/pull/2)。提交 `fb2c6ee61` 上的三项检查均成功，名称和 App ID 符合仓库规则。按要求核验合并组的策略，`fixture-head` 通过，`fixture-integration` 因无当前队列成员证明返回 `merge_group_membership_unavailable`，交付观测为 `ci_pending`。预合并提交 `261d08daf` 与旧合并组 `fc37f2bf5` 的文件树和父提交相同，提交 ID 不同。当前预合并提交没有检查记录，不能沿用旧合并组的结果。12 月 19 日只读查询 GitHub API，三项 head 检查仍与规则指定的 App 匹配，PR 未入队，预合并提交仍无检查。最近一次队列事件仍为 11 月 29 日的移除记录。[PR #3](https://github.com/ling-stack-org/ling-delivery-acceptance-20261123/pull/3) 已合并至 `68216b68b`。

### 联合协作验收

定时检查点支持在开放期间登记当前接受阶段的决定。关轮同时封存证据水位、工作项版本和策略。实际 Daemon 回归覆盖登记权限、关轮写入失败回滚、手动和到期关闭、恢复闸门、重启消费、同一决定只开一轮、Plan／控制／策略变更以及显式评估中采用迟到证据。 [定时协调准入](../../agents/ling-agent-operating-model-detailed-design.md#511-scheduled-coordination-admission)

本机频道的 Ling Agent 可以读取当前计划的阶段、开放检查点及与同一频道会话的当前消息一致的证据，并通过 Pi 工具登记决定。真实 Daemon 回归覆盖移动端只读回复的工具范围、其他工作项、过期 Plan、仅工作项可见的证据、脱敏、Run/Attempt 回执和重启后关轮评估。评估保留 Agent 来源，后续审议仍由已配置的裁决者负责。 [协调工具](../../../../packages/daemon/src/features/work-items/checkpoint-coordinator-tool.ts) · [频道联调](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

O9 联合回归在同一 Work Item 确认双端订阅、阶段进度、暂停与恢复、Verify、Review、GitHub Delivery、审议提交和恢复日志的证据归属与重启回放。草案计划可在接受前运行有明确角色的只读塑形。工作区设置可从 Host 许可范围内管理审议策略。 [联合验收](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

原生 Pi 阶段可通过 `work_item_coordination` 读取当前 Plan 明确共享的 Verify、Review 和已声明依赖的阶段产物。联合验收在 Daemon 重启后启动 QA，实际模型输入读到独立 Verify、Review 和 P01 封存结果。仅所有者可见的引用、旧计划、其他工作项及未列入依赖的产物会被拒绝。 [阶段证据](../../../../packages/daemon/src/features/work-items/stage-evidence.ts) · [联合验收](../../../../packages/daemon/test/app-server-release-acceptance.test.ts)

## 尚待完成的发布条件

| 工作包 | 代码或验收差距 |
| --- | --- |
| A1、B1、C1、C2 | workspace、Thread、Work Item 的 grant 和 WSS 已接入。专用 TLS 监听器实测分离控制和答复权限，支持用户答复原回执与撤权。目标游标已绑定存储代次、授权代次和目标。macOS Daemon 和 Linux SDK 已通过跨 OS 联调，独立物理主机网络及安装产物仍待验收。 |
| D1、D2、E1、E2 | 开工与 Pi 运行中的项目规则加载、显式 Claude 规则、两个开发 Skill、工作区 Verify、独立 verifier basis、托管工作树管理、候选改动分页、Turn 改动恢复、选中 hunk 转移和工作台浏览器验证报告已接入。各发行平台验证仍待完成。 |
| F1、F2 | 普通会话 Handoff 的候选封存、Goal 预算承接与接手已接入。CLI `app-server codex-host --thread <id> --state <file> --view` 在回环地址提供双端会话视图。本机 Codex `0.171.0-alpha.13.2`、实际 Ling Daemon 与受控 Provider 联调验证两端状态、Ling 在途排队、活跃 Codex Turn 指导、浏览器重连补齐、回执重放和审批提醒。故障回归覆盖原状态库升级、未写出的请求在重连后补投一次，以及已发出但缺少有效回执时保留待确认结果。本机模型的真实推理又覆盖了 Ling 侧在途排队、中断和重启后的回读，以及从持久事件向活跃 Codex Turn 追加指令与重放。Pi Host 在隔离工作树中经 CPA 验证逐请求预算预留、用量结算、写入与集成分别审批、重启回读和预算不足时零派发。其他 Runner 的预算验收仍待完成。 |
| O1、O3–O9 | GitHub 签名 webhook、轮询和显式接单归并至同一工作项。自动接单策略处理免打扰、并发、启动额度和派发前状态重查。现有 Task、AutomationRun 和同频道用户输入可显式关联工作项。已接受的计划能自动开启声明的阶段审议，并可等待当前 Workflow 结果包的交接回执。受影响阶段可单独暂停，后继阶段可显式引用已收敛或仍在途的独立成果，待执行阶段可接收定向消息和有原 Run 证据的 Agent 答复。工作项暂停期间拒绝新增定向消息。阶段客户端和支持协作工具的 Pi 阶段按 Run/Attempt 收发，Pi 在下一次模型输入接收消息和问答。Workflow 执行使用工作项重试上限，并可依据跨 Run 的结构化故障记录暂停单项阶段。可信 Verify 和已接受 Plan 指定的 Review 均可提供停滞恢复证据。决策检查点支持计划前和在途阶段的建议、接受与手工裁决。Device Work Item Bridge 的持久映射、receipt 账本和 App Server 入口已实现。已接受阶段可显式或按 Host 策略开启独立只读审议、按质疑结果投票，并将裁决应用到声明的候选依赖。定时检查点的登记和关轮自动评估已接入 App Server、SDK、MCP 和频道 Ling Agent。Pi 阶段已可限域读取共享的 Verify、Review 和依赖结果，启动检查由各证据所有者受理。同机 SDK 经回环 WebSocket 连接先后两个 Daemon 进程，确认受限身份和错误 owner 的写入均被拒绝，未知回执与 grant 在重启后保留。受信操作方核对本地测试文件，提交并重放成功回执后显式恢复工作项。跨主机 owner host 的设备执行和自动回传仍待验收。 |
| G | 跨构建 SQLite 回退、撤权、旧游标失效、上一版源码兼容、真实 Provider 只读试点和单文件写入重放已通过。测试仓库 PR #3 的合并及 Ling App Check 已对账。PR #2 未合并，2026-11-29 的重入请求在重启后仍为 `unknown`。Darwin 27.2.0 的受限运行时元组已采纳。`27fbd03f7` 通过 CPA 读取了受控窗口。`c117e11d0`、`cb5e711e7`、`1c895de9c` 和 `1288663c8` 用固定协议响应验证了同一原生读取，插件预览与 Run 快照的 36 条工具策略一致。五版均通过 DMG 安装启动、Office DOCX 写入及同机 WSS 回执重放。`1c895de9c` 和 `1288663c8` 均通过 14 项连续性检查。`1c895de9c` 另通过 55 种语言切换与重启及原生预览。`1288663c8` 验证了跨版本恢复时自动检查与手动检查的审计身份。五版原包在 Darwin 27.2.0 上均通过五项预检，Office 打包清单提案仍需独立复核及采纳。Darwin 27.3.0 上，`1288663c8` 原包启动成功，原源码预检通过四项，新增阻断为受限运行时系统指纹。 [Desktop 验收](../../../release/desktop.md) T01 离线预检可进入评审。三个实际开发任务、签名安装产物、独立主机 WSS、设备实测、外部合并和更多 Provider 试点仍需对应证据。 |

## 目标与开工顺序

交付目标覆盖持久会话、中途输入、双向推送、审批与用户提问、断线恢复、客户端接入及完整开发工作流。Agent Operating Model 还覆盖同一工作项内的共享证据、运行中改计划、阶段交接、跨 Run 进展判断、Agent 问答与按条件开启的审议。下表按技术依赖安排可独立审查的变更。每个工作包交付对应代码、回归和文档。最后以真实任务证明 Ling 可以在稳定工作区条件下用来迭代自己的代码。

```mermaid
flowchart LR
  A["A 协议合同与共用会话入口"]
  B["B 订阅与恢复"]
  C["C 审批、传输与客户端"]
  D["D 项目规范、工作树与候选"]
  E["E Verify、Review 与交付"]
  F["F 长任务交接与 Codex 接入"]
  G["G 真实任务和发布验收"]

  A --> B --> C --> F --> G
  A --> D --> E --> F
  B --> E
  C --> G
```

| 工作包 | 依赖 | 交付 | 合并前验收 |
| --- | --- | --- | --- |
| A1 协议合同 | 主线基线 | 在 `packages/contracts` 定义方法、事件、Item、版本、能力、错误、权限和示例。生成 JSON Schema 与 TS 类型。 | 带版本的精确 params/result 验证。正反样例覆盖边界、可选输出字段、未知类型和能力。消费者可独立使用生成合同。 |
| A2 会话接收 | A1 | 在 daemon conversations/threads 提取共用接收、派发与回执。接入 Thread/Turn/Goal 生命周期及附件。以 `thread/resume` 附着、`turn/resume` 执行恢复。 | HTTP/SSE 及协议端同一语义。并发提交、一条请求重发、过期版本、接收后断线、暂不可用配置有可重建结果。 |
| B1 持久事件与回放 | A2 | 复用事件 Hub、Control Plane 工作区水位、Run 和会话投影。填补计划、Goal、待决请求和 Item 终态索引，定义与 Thread 无关的 Work Item 事件寻址及游标规则。O1 提供工作项归属和授权投影。 | 从游标和快照恢复同一订阅目标。验证水位竞态、保留窗溢出、重复、权限变化、跨工作区及旧订阅兼容。工作项接通后验证会话关联前后的持续回放。 |
| B2 实时 Turn 控制 | A2、B1 | 接入运行中普通消息、显式指导、排队和停止并重定向。按 Runner 能力、`expectedTurnId`、`expectedTurnRevision`、输入归属和适用的计划版本核对受理与实际投递。 | 在同一连接收事件并发指令。普通消息可查来源和排队状态。延迟的指导遇到停止或换计划时按旧绑定处置。并发操作、已准入的效果和停止回执分别有证据。 |
| C1 客户端身份与服务端请求 | A2、B1 | 使用工作区注册、凭据和按操作授权，桥接 Approval/User Input 的持久待决记录与传输请求。 | 观察者、控制者和审批者权限按配置。跨会话陈旧决定、过期与撤销、并发决定及多客户端重连通过。 |
| C2 传输、SDK 与 CLI | B2、C1 | 同一 Daemon 入口提供 stdio、Unix socket、回环 WS 和认证 WSS。实现有类型客户端、live 接口、自动重订阅、诊断探针和 schema 命令。Unix socket 重启前探测 stale hard link，只清理确认无监听者的路径。 | 相同协议样例覆测全部声明传输。验证过载、认证、事件/回复顺序、客户端重启、stale socket 恢复、保留 Run 与健康边界。 |
| D1 仓库指令与技能 | A2 | 在 Daemon 的输入准备接入项目规则解析、来源显示、`instructions/init`、Doctor 项目诊断及内置技能入口。扩展 Context Inspect。 | 根与子目录优先级、多工作树、安全路径、文件更新、导入冲突和预算可见。旧 Run 使用实际封存版本。 |
| D2 开发环境与候选 | A2 | 扩展现有受管 worktree 所有者，纳入环境就绪、写入租约、补丁冲突和恢复。共享候选捕获及文件覆盖信息。 | 并行写入各自工作树。主 checkout 的脏文件、用户外部编辑和候选变动有可复核保护证据。 |
| E1 Verify 与运行配方 | B1、D1、D2 | 确定性检查计划、信任和配方版本、Host 执行、Web/平台运行证据、结果与快照绑定。将实际状态纳入既有 Run/Terminal Report。 | 按 diff 选定向检查。命令失败、UI 断言失败、取消、输入漂移、日志截断和清理不确定均有准确结果。 |
| E2 Review 与交付 | D1、D2、E1 | 复用 Code Assessment，加载基线审查规则，接入 `simplify` 与修正 Turn。扩展 Goal 验收，提供校验候选与 CI 证据适用范围的入口。 | 审查输入、独立上下文、旧发现版本和候选身份可见。只有适用当前候选和验收依据的证据可以满足对应条件。 |
| F1 长任务交接 | B2、D2、E2 | 将阶段、候选、决策、证据、阻塞和未决动作封存为 Handoff。沿用 Goal 监督和执行循环，在压缩、换会话或换执行人后重建原目标和已兑现的进展。 | 恢复后核对最新已接受的目标和候选。同一缺项、负责人和重试消耗可查。受理、派发、开工状态可区分，已执行的动作和结果未知的动作由原所有者核对。 |
| F2 Codex 接入与会话界面 | C2、E2、F1 | 给现成 Codex 提供本机 MCP 桥接和 CLI/skill 入口。可编程宿主分别连接 Codex App Server 和 Ling App Server，使用 Ling SDK 处理持续推送、在途干预和重连，并在宿主自己的会话视图呈现进度。 | 实际 Codex 经 MCP 提交、读取和控制同一 Ling Thread。可编程宿主经两端真实连接显示实时状态、提交干预、处理审批提醒和丢线重订阅。递归委派和重复消费有端到端结果。 |
| G 自研和发布验收 | C2、E2、F1、F2、O4、O9 | 执行下文矩阵，形成带候选版本的发布和自研准入证据。 | 真实 Provider 与代码任务、协议恢复、平台、安装和远程声明均有对应证据。联合交付纳入跨入口受理、CI 依据、调度恢复和团队协作的验收结果。 |

## 补充整合工作包

App Server 之外的团队、任务、外部 Agent 和 GitHub 设计不能各自形成第二套状态机。它们作为整合层接入已有合同，交付顺序如下。

| 工作包 | 依赖 | 交付 | 合并前验收 |
| --- | --- | --- | --- |
| O1 Agent Work Item 与团队运营 | A2、D1、现有 Channel Team Operating System、外部来源身份合同 | `AgentWorkItem`、来源与 Goal 绑定、现有分配与派发回执、speaker/observer 投影和收件箱事件。按授权的结构化 Work Item 或 GitHub 对象标识归并入口，在工作区内原子确认来源绑定、默认 Work Item 及首次派发意图。现有所有者负责派发。计划阶段映射到 Workflow 步骤。 | 同一任务由 GitHub、会话和 Codex 同时提出时取得一个默认主执行。重复受理可追溯至同一派发回执，另行执行需显式授权，相关 PR 使用受信关联。过期、重指派与取消由原运行所有者恢复。 |
| O2 External Agent Federation | C2、现有 External Agent Runner Adapters | 外部 Agent 注册、能力握手、Work Item 提交、双向事件、审批/提问、重连、递归防止和 unknown outcome。 | Codex、Claude Code、LobeHub 或 ACP adapter 的 capability mismatch、断线、审批、取消、事件回放和重复 dispatch 均有结果。 |
| O3 Task Inbox 与自治策略 | O1、Automations、Channel Team Operating System | 按版本化的 `AutonomousIntakePolicyV1` 配置人工、建议或自动送入主 Agent，应用筛选、优先级、安静时段、预算和暂停策略，并为每次评估保存 receipt。 | 默认人工接入。符合规则的建议可手动接受，显式启用的来源可以自动提交。暂停和预算限制产生可回查的 suppressed/paused 结果，重复来源关联已有执行。 |
| O4 GitHub Delivery Loop | O1、E2、GitHub Automation 与 GitHub 合并策略 | 关联 Issue、PR 和 CI，记录实际验证对象、检查来源及运行尝试。精确集成证据依赖合并队列或等效的执行时校验。严格保护适用于允许 up-to-date head 证据且执行身份受必需检查约束的策略。外部合并按实际结果对账。 | head 固定且 base 推进时，旧集成证据只能用于历史对象，适用的 head 检查按政策保留。覆盖同名检查的来源差异、迟到结果及读取证据后发生的 base 变化。以实际合并结果和适用证据完成 Goal。 |
| O5 Memory/Skill Feedback | O1、E2、Memory/Skill review owners | Work Item provenance、Experience candidate、Memory/Skill/Channel review 和失效策略。 | 候选能追溯源 Run 与证据，拒绝/过期可见，推广不能扩大工具、审批、Provider 或工作区范围。 |
| O6 Device Work Item Bridge | O1、Ling Device Fabric | 项目 Work Item 与设备图节点、owner host、WorkUnit、Attempt、receipt 和跨设备反馈的持久映射。App Server 提供 read/bind/receipt，并用 Work Item 控制、graph revision、owner route generation 和幂等键挡住旧动作。 | Core SQLite 重启回归和实际 Daemon RPC 回归已覆盖绑定、unknown receipt、owner 错误、旧 graph revision 和重连读取。同机 Device Fabric owner 已通过合成寄存器读取和重启回放，操作员显式映射回执。自动回传、跨主机传输和硬件动作仍待联合验收。 |
| O7 共享证据板与阶段协作 | O1、B1、D2、现有 Automations | 按来源、候选和权限投影共享证据。复用 Workflow 结果包与交接意图，接入角色简报、轮次、直接消息和同级问答。日/周协调动作原子提交终态 Automation 回执和轮次事件，或提交带类型化原因的跳过结果。接入新计划、交接和跨 Run 进展。 | 日/周轮次在提交边界崩溃后可用原调度身份核对，恢复已提交轮次的截止时间。验证并发贡献、关闭、跨轮次问答、旧证据、计划修订、定向投递及接手恢复。重试和换 Run 时累计进展与预算可核对。 |
| O8 审议与投票 | O7、E2、现有 Workflow 和团队参与合同 | 实现 `DeliberationTriggerPolicyV1` 和角色判定。在计划形成、已声明决策点和运行中临时决策使用各自的准入路径。复用 Workflow 编排提案、质疑、条件投票和汇总，向原依赖提交有版本的决策回执。 | 同一争议从多个来源到达时关联同一决策。同一决定修订只受理一轮。验证父工作流图保持原接受版本、只有当前有权裁决能解除相应依赖，以及改范围走新计划接受。保留平票、预算、缺证据、取消和换候选回归。 |
| O9 协作界面、协议与联调 | O8、F2 | 通过 App Server 方法、事件、SDK、CLI 与客户端视图交付阶段、简报、消息、问答、交接、审议和当前阻塞。接入无 Thread 工作项的预接单订阅和有权限的轮次配置。 | 在同一工作项验证接单前订阅、P01 到 P02 与 QA 的交付、在途消息和改计划、接手重建、审议回接和空转停止。重连后核对原回执、当前候选及实际派发次数。 |

这些工作包对应 [Ling Agent Operating Model](../../agents/ling-agent-operating-model.md) 和 [详细设计](../../agents/ling-agent-operating-model-detailed-design.md)。它们补充 App Server 的协议方法，但不新增替代 Thread、Goal、Workflow、Run、Approval 或 Device Fabric 的独立执行系统。

O7 在工作项、候选和事件合同可用后可与 E1、E2 并行。O4 使用 E2 的证据适用性接口，把 GitHub 的来源、验证对象和合并回执交回同一验收所有者。O8 使用 E2 的审查证据和验收规则。O9 复用 F2 的会话组件和传输。O4 和 O9 的结果进入 G 的发布验收。 [阶段协作](../../agents/ling-agent-operating-model-detailed-design.md#57-plan-stages-and-stage-briefs) · [审议触发](../../agents/ling-agent-operating-model-detailed-design.md#54-deliberation-workflow) · [O9 联合验收](#o9-联合验收)

接口变更的代码所有权以现有目录为准。Contracts 管公共类型和解析，Core 管事务和证据索引，Daemon feature 管领域行为，`server` 管协议及传输，API Client/CLI 管连接及消费。前端控制与证据视图沿用共享会话组件和本地化目录。新文件按实际职责拆分。

## 补充可靠性准入工作包

这四项不是新的执行系统。它们把现有验证、控制、迁移和协议所有者接到自研准入条件。

| 工作包 | 交付 | 合并前验收 |
| --- | --- | --- |
| E1/E2 Trusted Verification Basis | Plan/Goal 冻结可信验证器来源、覆盖和 producerRefs。候选修改测试、脚本、发现配置或 CI 规则时，重新计算适用性。 | 用同一 pnpm test 命令制造断言被删除或选择器被改写的绿测，Goal 不能完成。独立可信检查或新接受版本替代后才可继续。人工结案保留单独例外。 |
| O1/O9 Work Item Control | `workItem.control`、pause/resume/cancel、控制代次、跨 Workflow/Automation/Delivery admission latch，Thread hard-delete 依赖检查。 | linked Workflow、审议、静默 Automation、待投递 Delivery 同时存在时暂停只挡新准入。重启、未知外部效果、恢复、删除预览竞态都不能重开或重复派发。 |
| G1 Cutover and Rollback | 稳定版/候选版切换清单、迁移快照、effect/receipt/revocation journal、store/auth epoch 和回退后 reconciliation。 | 候选版写入外部回执后崩溃，旧版从切换前快照启动。旧游标和撤销凭据失效，原回执被核对前不允许新派发，外部效果只归属一次。 |
| C2/F2 Compatibility Matrix | 按发布版本声明 Daemon、SDK、CLI、MCP bridge、Codex host 支持组合。 | 实际上一版/候选版产物双向连接，覆盖待决控制、审批、cursor、unknown outcome 和撤权。未支持组合拒绝新副作用而保留原收据恢复。 |

## 跟着代码开工

### A1 与 A2 的实施入口

1. 从 [Turn 类型](../../../../packages/contracts/src/turns.ts)、[会话输入与输出](../../../../packages/contracts/src/conversations.ts)、[审批类型](../../../../packages/contracts/src/approvals.ts) 和 [Control Plane DTO](../../../../packages/contracts/src/control-plane.ts) 定义兼容的公开投影。先补 `initialize`、`thread/start`、`thread/resume`、`turn/start` 和带 Thread/Turn 事件的行为样例，为完整方法表建立相同的验证模式。
2. 从 [普通对话路由](../../../../packages/daemon/src/features/conversations/routes.ts) 追踪输入、保存与真正的 Run 派发。让 HTTP 和 App Server 使用同一个接收入口，在同一正常会话生命周期落下收据。用现有会话详情核对线程、Turn、提交 Item 及 Run 归属。
3. 先用临时 SQLite、临时 Git worktree 和可重复的本地 scripted Provider 实现往返、延迟回复、待决审批和终态案例。所选测试用例继续作为回归。以真实 API 和正常 tool authority 走完链路。
4. 从现有回放、出站背压和断连 Run 测试接力。设置 commit 之后、回执返回之前的断线检查，并核对解析后的终态和已写入的效果计数。追加 Work Item 关联 Thread 前后、订阅重叠及授权修订导致游标失效的夹具。 [回放 API](../../../../packages/daemon/test/control-plane-api.test.mjs) · [出站背压](../../../../packages/daemon/test/rpc-stream-backpressure.test.mjs) · [断线 Run](../../../../packages/daemon/test/rpc-run-detach-backpressure.test.mjs)

### O1 与 O4 的实施入口

1. 复用外部来源规范化和现有分派入口。通过结构化引用解析同一工作区内有权访问的 Work Item 或规范 GitHub 对象。受理在同一事务内绑定来源，确定默认 Work Item，复用已有派发身份或记录唯一的首次派发意图。该意图由现有所有者消费。按获准的显式引用和受信 PR 关联匹配，覆盖并发首次接单、失去响应后的重试、授权隔离、相似文字和显式另起执行。 [目标身份](../../agents/ling-agent-operating-model-detailed-design.md#32-work-item-target-identity) · [Work Item 存储](../../../../packages/core/src/storage/sqlite/work-item-store.ts) · [外部来源](../../../../packages/core/src/external-work.ts) · [会话派发](../../../../packages/daemon/src/features/channels/channel-turn-dispatch-lifecycle.ts)
2. 在 GitHub 证据入口保留仓库、PR、head、base、验证基准（`head`、`integration` 或 `merge_group`）、实际被测对象、检查来源和 run attempt。需要精确集成证据时，由仓库强制的合并队列或等效机制在合并时核对已验证的集成基准。允许 up-to-date head 证据时，由启用严格保护的仓库在合并时为该调用身份校验当前性和必需检查。外部完成的合并通过读取实际被合并对象及适用证据对账。保持 head 固定，分别演练 base 推进后旧检查到达和合并操作竞态。 [CI 证据与合并合同](../../agents/ling-agent-operating-model-detailed-design.md#74-ci-evidence-and-merge-guard) · [CI 来源](../../../../packages/core/src/external-work-ci-triage.ts) · [外部动作](../../../../packages/core/src/external-work-actions.ts)

### O7–O9 的实施入口

1. 从团队证据存储、步骤结果包和交接接入证据、阶段简报、角色投影、轮次和消息。复用 Workflow 启动归属和恢复入口恢复已接受的交接。覆盖接受后尚未受理派发，以及派发已受理而客户端尚未看到状态两个断点。 [证据存储](../../../../packages/core/src/storage/sqlite/channel-team-evidence-store.ts) · [步骤结果包](../../../../packages/daemon/src/features/channels/workflow-step-packets.ts) · [Workflow 交接](../../../../packages/daemon/src/features/channels/workflow-handoffs.ts) · [步骤派发](../../../../packages/daemon/src/features/runs/workflow-step-start-admission.ts)
2. 接入 Automation 调度和工作区 SQLite 存储。配置和 `AutomationRun` 账本使用既有 Automation Thread。`coordination_round` 以显式绑定的同工作区 `workItemId` 为目标，接单前的无 Thread 工作项也可受理。按 `automationId + scheduledFor` 在同一事务内核对定义、目标和授权，提交终态 `succeeded`、`CoordinationRound` 和事件，或提交终态 `skipped` 和稳定原因。轮次创建本身是存储动作。`skip` 和 `run_one` 只处理未受理时段。已提交时段重放原回执，由轮次所有者恢复原截止时间。测试事务提交前后退出，核对回执、轮次、事件和 Runner 实际启动计数。 [定时受理合同](../../agents/ling-agent-operating-model-detailed-design.md#511-scheduled-coordination-admission) · [调度入口](../../../../packages/daemon/src/features/automations/scheduler.ts) · [Automation 存储](../../../../packages/core/src/storage/sqlite/automation-store.ts) · [计时器回归](../../../../packages/daemon/test/automation-scheduler-timers.test.mjs)
3. 接入 `DeliberationTriggerPolicyV1`、独立准入的只读审议和原依赖的决策消费。用 scripted Provider 验证三种入口、意见被证据解决、开票、平票、迟到裁决和改范围。以现有 Goal 和执行循环为基础验证跨 Run 的进展归并、阻塞与预算。 [Workflow 调度](../../../../packages/daemon/src/features/channels/orchestrator.ts) · [汇合证据](../../../../packages/daemon/src/features/channels/workflow-fanin.ts) · [Goal 监督](../../../../packages/core/src/goal-supervision.ts) · [执行循环](../../../../packages/daemon/src/features/runs/execution-loop-detector.ts)
4. 用 Web 和有类型客户端打开同一 Work Item，在关联 Thread 前建立订阅。关联后从两端提交普通消息与显式干预，并核对两种订阅的实体投影。以同一工作项运行下方验收，重开后恢复最新已接受版本和当前可执行的步骤。

源代码实现和测试可从这里开始。发布跟踪按 [贡献流程](../../../../CONTRIBUTING.md#before-you-start) 建立，关联设计和工作包。开放 Issue 和 PR 以仓库搜索及外部发布授权为准。

### 开发起步命令

按仓库安装闭包准备本地依赖。Web 依赖 Desktop 共享源码的类型解析，完整锁文件安装可覆盖这条构建边。CI 的 Node、Rust 以及平台选择见 [CI 维护手册](../../../maintenance/ci.md)。

```bash
corepack pnpm install --frozen-lockfile --ignore-scripts --prefer-offline
corepack pnpm --workspace-concurrency=1 --filter '@ling-stack/cli...' -r build:ci
corepack pnpm --filter @ling-stack/contracts typecheck:ci
corepack pnpm --filter @ling-stack/api-client typecheck:ci
```

新增用例遵循 [测试政策](../../../../CONTRIBUTING.md#testing-policy)，以可观察行为、原有数据、失败恢复和授权范围为断言。测试默认 TypeScript，使用 owning runner 发现并纳入测试 typecheck。源码校验优先跑受影响包与消费者。原生依赖、安装包和真实调用使用其对应工具链和批准范围。文档随实际交付补状态、命令与证据链接。

### 本地准备记录

| 项目 | 状态 |
| --- | --- |
| 隔离开发分支 | [PR #747](https://github.com/ling-stack-org/ling-stack/pull/747) 的历史合入提交为 `4b357d2b5`，PR #761 已以 `15ae544c2273ba55adcc84cee554e36af5c8f6c8` 合入 `main`。 |
| 目标态、协议、验收与索引 | 本组设计文档，按上表的真实代码入口接入。 |
| 重叠工作搜索 | 核对主线的 Ling Server Connectivity、Ling Device Fabric、原生执行引擎和现有 RPC，GitHub 开放 Issue/PR 的 “app server” 搜索均为空。 |
| 依赖及源码基线 | macOS arm64，Node 24.22.1、pnpm 10.0.0、Rust 1.97.1。完整锁文件安装后，Contracts、API Client、Daemon 和 CLI 的 `build:ci`/`typecheck:ci` 通过。 |
| 包与现有协议回归 | 定向 App Server、重启、持久化、federation、dispatcher、客户端重连、MCP、stdio/Unix socket 和配置 Pi Runner 验收通过。CLI 返回产品版本 0.6.1 与既有 Daemon 协议版本 1。 |
| 端到端目标验收 | 随工作包实施，见下方矩阵。当前 Framework Assurance 的 F3-B 真实试点为 BLOCKED，试点准入以其所有者公布的状态为准。 |

## 验收矩阵

| 验收 | 环境与入口 | 必须观察到的行为 |
| --- | --- | --- |
| 协议合同 | 生成 schemas、Node SDK、CLI 与 scripted client | 握手、能力选择、完整命令/通知表、合法和非法请求、版本、分页、稳定错误。旧 HTTP/SSE 与 `/rpc/stream` 用例继续通过。 |
| 连接生命周期 | 真实 Daemon，stdio、Unix socket 或回环 WS，故障注入客户端 | `server/ping` 保活、`server/draining` 优雅停机、`server/restarted` 重连提示和 `$/cancelRequest` 均有可回查结果。请求级取消不撤销已提交副作用，停机期间不接受新的副作用派发。 |
| 双向控制与在途输入 | 真实 Daemon，支持与不支持在途输入的 Runner，两个客户端 | 运行中普通输入有持久回执。指导在支持的模型边界投递，否则按已选择的排队或停止路径处理。用户改需求时受影响步骤按接受版本暂停及接回。延迟输入和重复投递的处理可核对。 |
| 回放与阻塞 | 临时 SQLite，有限缓冲，故意断开父客户端或 Daemon | 滞后/过期游标后有快照。待决审批、活跃/终态 Run 和未知外部结果均可重新查看。已执行动作凭 Host 回执保持单次。 |
| 权限与隐私 | 本地和认证远程配置，受限/撤销调用方 | 工作区和 worktree 越权、错误凭据、过期会话、跨线程审批、敏感内容投影、重放旧决定被正确处理。 |
| 项目规则和验证 | 多包 Git 仓库与受控环境 | 按路径载入有效规则，能查实际执行版本。识别 docs-only、测试变更、Web 行为和运行时变化。检查超时、少跑、失败或候选变化保持可见。 |
| Trusted Verification Basis | 同一候选、候选修改测试/脚本/发现配置的受控夹具 | 同一命令返回成功但可信断言或选择器发生变化时，旧证据不满足 Goal。验证器来源、覆盖 digest 和 producer refs 可回查，独立替代或新接受版本才能解除阻塞。 |
| 交付与审查 | 同一候选、独立审查和 CI 回执 | 修复可追溯到发现和实际回归。Goal 逐项核对候选和必需发现处置，通过当前适用的检查结果确认 CI 条件。 |
| 真实 Codex | 现成客户端 + 本机 MCP，以及连接两端服务的可编程宿主 | 现成 Codex 可提交、按游标读取和控制任务。宿主视图在真实 Codex 与 Ling 同时连接时持续显示 Ling 事件，可提交明确干预并在重连后补齐。记下实际宿主、入口、可观察界面和版本。 |
| 平台与安装 | macOS/Linux 的 stdio/Unix socket/WS，Windows 的 stdio/WS。覆盖声明的远程 WSS 与实际发布客户端 | 记录目标 OS、架构、安装包、传输和认证方式、退出和资源清理结果。安装、签名、命令沙箱和真实远程路由结果各有证据。 |
| App Server operator 边界 | 认证及未认证的回环连接，两个工作区，受理中的 Run、Approval、Verify 与 External Agent | Turn 执行、恢复派发、排队和中断、Run 启动和取消、Thread 删除、Goal 变更和计划接受需要已授权的连接。Verify 启动和取消、Review 写入、Approval/Input 决策以及外部 Adapter 派发各自核对授权。能力发现按当前连接公布执行与控制范围。 |
| 项目自研 | 以下三个真实任务，稳定工具链与候选实例隔离 | 代码行为和运行状态都能复核。记录任务完成、约束遗漏、人工纠正、使用的模型和验证结果。 |
| Agent Work Item | 频道、GitHub、Automation、外部 Agent 和设备节点的统一收件箱 | 来源版本、现有派发回执、Goal、Run、Delivery 和反馈可追溯。重复源与并发提交返回同一回执。Workflow 内的授权并行步骤各自持有执行记录。 |
| 跨入口归并与首次受理 | 临时 SQLite、GitHub webhook、两个分别从对话和 Codex 提交结构化引用的获准调用方，以及一个受限调用方 | 打乱 webhook、对话和 Codex 的到达及重试顺序，工作区内只有一个默认主执行及初始派发，各入口回执可追溯。另测受信 PR 关联、相似文字、越权引用、先受理后断线，以及获准另行执行后默认归属的读取。 |
| Work Item 接单前订阅 | 无初始 Thread 的 GitHub 或 Automation 工作项，两个不同范围的客户端 | 获授权的客户端能查询、订阅及恢复游标。关联 Thread 前后 Work Item 身份一致。重叠订阅的事件只应用一次，作用域变化重新取授权快照。 |
| External Agent Federation | Typed Client、Codex bridge、受控 external runner | 能力、权限、Worktree、审批和事件回放保持一致。断线和 unknown outcome 不触发隐式重试。 |
| GitHub Delivery | 受控 GitHub 夹具和获准测试仓库，固定 PR head 并推进 base，构造仅验证 head 及验证集成对象的检查 | 能检查来源 App、工作流、运行尝试和实际被测对象。base 推进使旧集成证据失去适用性，仍适用的 head 证据按政策保留。比较同名异源结果、迟到尝试、合并预检后 base 推进及队列集成对象的变化。用真实 GitHub 测试仓库确认声明的合并保护在执行时约束当前调用身份。外部合并按实际回执及适用证据对账。 |
| 共享证据板 | 临时 SQLite，两个写入者，一个受限读者 | 并行提交、重复请求、冲突更正、来源权限变化、快照与跨客户端回放均可复核。无权读取的原始材料和派生摘要不进入投影。 |
| 阶段简报与 Agent 交接 | 已接受的多阶段 Workflow，工程和 QA，实际 Daemon | P01 验收后向 P02 和 QA 提供各自所需的材料。同级问答只等待受影响的依赖。旧候选交接可退回，补齐后按当前证据接手。重连后不会重复派发。 |
| 跨 Run 停滞与恢复 | 同一工作项、多个 Agent、可重复的失败与新证据 | 多来源报告归并，临时审议、重连或重试保有该工作项的已消耗预算。达到停滞阈值后记录阻塞，取得相关新证据或接受后续计划才重新判断。 |
| Work Item 控制与删除 | linked Workflow、Deliberation、Automation、Delivery、External Agent、Device WorkUnit、Thread hard-delete 和真实 Daemon | pause/cancel 阻止新的执行、副作用、轮次和交接派发，但允许授权读取、对账、已有轮次的状态/阻塞收尾和必要证据追加。resume 不清除其他 holds。unknown effect、重启、删除 preview→commit 竞态和独立 effort 均有正确结果。 |
| Agent 协作节奏与消息 | 临时 SQLite，`CoordinationRound`，两个 Agent 和一个协调者 | 覆盖五种轮次、原子关闭、取消、失效、父子投递、跨轮次问答、超时、互等和重放。所有后续执行使用原派发回执。 |
| 定时轮次原子受理 | 临时 SQLite、受控时钟、真实 scheduler，配置 Thread 与无自身 Thread 的 Work Item，注入提交前及提交后应答前退出 | 提交前退出由未受理时段策略处理。提交后核对一次终态 `succeeded` 及同事务的轮次和事件，或一次终态 `skipped` 及稳定原因。重复调度复用原回执，轮次恢复原截止时间。覆盖工作项目标不可用和权限撤销，轮次创建的 Runner 启动计数为零。 |
| 自研切换与回退 | 候选 Daemon、稳定 Daemon、SQLite 一致性快照和故障注入 | 候选操作回执、撤权、store/auth epoch、旧 cursor、unknown outcome 在回退后可对账。未完成对账前不重派发，外部效果无重复。 |
| 发行版本组合 | 冻结的上一版/候选版 Daemon、SDK、CLI、MCP bridge 和 Codex host | 双向升级顺序、待决请求、审批、cursor 和撤权均有证据。未支持组合拒绝新副作用并保留原收据恢复。 |
| 审议与执行边界 | 固定候选、scripted Provider、真实 Daemon 和两个客户端 | 按配置开启审议后能查触发依据，事实解决则直接汇总。开票时封存候选与证据，平票后保留结果和裁决依据。覆盖票不足、必需检查失败、重启、取消和候选变化。审批、Verify、Review 和交付保持各自的证据要求。 |

### 三个实际开发任务

发行验收还需取得签名安装包、受支持的多平台传输、双端宿主和回退后 journal 对账的实测证据。本地的 WebSocket、SQLite、配置 Pi Runner、受控 External Adapter 和已安装 Codex MCP 用例覆盖下表的子场景。三个实际开发任务需按试点准入流程使用真实 Provider 验收。

与 [Framework Assurance](ling-framework-complementary-implementation-plan.md) 复用基线、证据来源绑定和真实试点准入。开始真实 Provider 验收之前，从仓库历史固定任务的起始提交、环境、验证策略和验收断言。保存红测或前置行为作为输入，运行方只收到任务和授权的仓库上下文。

| 样本 | 任务原型 | 验收重点 |
| --- | --- | --- |
| 可复现 Bug | 从已有回归中选一个受理收据、重连或视图状态 Bug，在修复前提交复现。 | 定向行为断言在修复后通过，相关既有测试保留，独立审查能定位改动和受影响行为。 |
| Web 交互 | 选择已有会话工作台、审查详情或验证视图的一个真实交互需求。通过实际启动的 Web 和测试数据验收。 | 看见预期 UI 行为、错误状态和截图/断言，刷新后状态准确，报告能解释环境覆盖。 |
| 跨模块长任务 | 选择同时涉及 Contracts 和 Daemon 或 Web 的真实交付项，中间在已验证阶段断开客户端，主动交接给新会话。 | 原始范围和验收项都可找回，Git 与证据一致，受理和已发生效果有回执，后续测试和审查覆盖同一候选。 |

#### 历史样本与验证器校准

在 macOS arm64、Node 22.22.1 上，三个起始提交的检查都复现预期失败，对应参考提交用相同断言通过。各运行方代码快照是只有起始提交、没有远端或 Git objects alternates 的浅克隆。参考提交和验收测试保存在独立验证目录。下表记录预期行为与验证器的 SHA-256，作为真实试点的起始输入。

| 样本 | 起始提交及参考提交 | 校准结果 |
| --- | --- | --- |
| 已拒绝审批的 Run 无法正常停机 | `63b76781a` → `61c96ad9a` | 起始构建返回 `harness_shutdown_incomplete_stores_retained`。参考构建重启后原 Run 和 WorkUnit 进入失败终态，命令为 `known_no_start`，仅一条拒绝记录和一次 Provider 调用。Daemon 测试 `a durable approval denial settles its original Run during Daemon restart`。测试文件 SHA-256 `18791c95b04345adba9f2a9766a3b3276bfa81331350c93caeb7be13bdec0148`。 [参考提交](https://github.com/ling-stack-org/ling-stack/commit/61c96ad9ac9f934d000ba7c8ed3a8cd2a15483dd) |
| Review 工作台的 Verify 入口 | `ababb42a3` → `512fafb55` | 起始构建缺少 Verification 按钮。参考构建的 Web 通过真实 Daemon 启动 Chromium 检查，显示验证输出，刷新后保留原结果和候选变更提示。Web 测试文件 SHA-256 `cd7dfa0217ffda6087ab84d2d0dd826371f70087f14151afc6f14012aba6cc00`。 [浏览器检查](../../../../apps/web/e2e/workspace-verification.spec.ts) · [参考提交](https://github.com/ling-stack-org/ling-stack/commit/512fafb552f17fdb11b3f1f8a631d9e089961693) |
| 跨会话接手并保留原 Goal | `1147002cf` → `91a0a82c2` | 起始构建无法在失败后读到 Goal 转移收据。参考构建重启后两个客户端复用同一接手 Thread、Run 和预算。Daemon 测试 `a sealed Handoff transfers one Goal and resumes one conversation after restart`。测试文件 SHA-256 `9eef7236162d5e41e56d9caf89f6d1efca64b6a60923a8c89302b3bbd052c8ce`。 [参考提交](https://github.com/ling-stack-org/ling-stack/commit/91a0a82c256834961b02529f2de0fd33aaa6d602) |

2026-12-02 使用 Node 22.22.1 复核了三个样本。停机样本保留原红绿日志。Web 和接手样本均由冻结验证器在独立目录重新运行。Web 起始版本在 Review 中没有 Verification 按钮，参考版本通过真正的 Chromium 检查，刷新后仍可见通过状态和候选变更提示。接手样本的起始版本缺少 Goal 转移收据，参考版本在重启后复用同一后继 Run。三个运行方仓库各只含一个起始提交。校准期间模型调用为零。

对之前六个真实 Run 的 SQLite 快照，使用候选 `4e5236514` 的只读 Host assurance HTTP 处理器和 SDK 逐项核验。单文件写入的 Run 和 Attempt 都已成功；端点返回两个带摘要的 JSON 工件。文件本身也通过独立摘要核查。该 Run 的 Host 成本账本没有 charge，隔离、准入和评估域均为 `not_applicable`，效果仍为 `unknown`。正式 readiness 校验因缺少隔离安全计划而返回 `host_readiness_admission_mismatch`。其余五个 Run 均没有可供该端点使用的封存工件，返回 HTTP 409。此次核验没有发起新的 Provider 请求。

两项 Daemon 校准使用受控 Provider。浏览器校准验证真实应用入口与独立检查。真实的跨模块试点仍需由 Ling 在已验证阶段断开后接手，提交自己的候选，再由相同的独立检查验证。

每次记录起始提交、最终候选、版本、验证范围、耗时和人工返工次数。需要比较 Codex 时使用同一起始提交、任务与验证器，在相同模型可用时固定模型，并记录 Runner、权限和环境差异。真实 Provider 的预算和请求上限在实际试点前登记。定向离线和 scripted Provider 回归可以先独立完成。

正式用 Ling 迭代 Ling 时，由稳定版控制端操作开发 worktree，候选实例使用独立 `LING_STACK_HOME`、端口和测试数据目录。合并前取得已启用的 CI 与项目验收证据。部署和升级通过发布流程，稳定端保留可接手候选的路径。

### O9 联合验收

用实际 Daemon、临时 SQLite 和一个从授权来源进入的跨模块工作项接通 Web 和有类型的 App Server 客户端。计划内设 P01 合同阶段、P02 实施和与其部分并行的 QA。用 scripted Provider 固定故障和并发次序。故障分支从该工作项的相关阶段恢复测试环境。真实任务样本检验正常接手和当前候选验收。

| 顺序 | 操作 | 必须观察到的结果 |
| --- | --- | --- |
| 1 | 在 GitHub 工作项尚未关联 Thread 时读取并订阅。同一 GitHub 对象从会话和 Codex 并发明确提出，接单后关联 Thread。引入另一授权范围及重叠订阅。 | 两个获准入口归入同一个默认主执行和初始派发，Work Item ID 贯穿关联前后。客户端依范围接收事件，只应用一次重叠事件。作用域变化时从当前授权快照恢复。 |
| 2 | 在计划阶段评估接口方案，接受计划并完成 P01 的必要检查。 | 计划阶段的只读分析可回查，派发由接受后的原 Workflow 负责。开工和阶段评审各有简报。P02 获取被接受的接口和输入，QA 获取对应断言及候选引用。 |
| 3 | P02 执行期间，用户询问进度、发送普通补充并提交一次显式指导。主 Agent 与 P02 定向交换状态。QA 在检查轮次关闭前发问，并在轮次关闭后收到答复。 | 进度问题从当前授权快照答复。普通消息和当前 Turn 指导按各自入口受理，按回执核对入队、进入模型输入和答复。原验收版本仍适用。QA 只等待被该问题影响的依赖，独立准备继续。 |
| 4 | P02 修改实现但保留接口，随后用户明确要求改已接受的 P01 兼容合同。在计划接受竞态中提交一条绑定旧版本的外部控制指令。 | 首次改动只重验受候选影响的证据。明确改需求后，受影响的新动作等待，已受理的动作在原所有者下确认结果。新计划只替代受影响阶段的输入，保留独立成果及原工作树。旧指令和迟到输出可追溯，新的完成事实绑定当前版本。 |
| 5 | 交接时给 QA 提供引用上一候选的验证结果，退回并补齐证据。测试交接已接受、派发尚未受理时 Daemon 崩溃，以及派发已受理、开工状态尚未投影时重启。再模拟接手人不可用。 | 退回标明缺项和修复人。复用同一接受回执和步骤派发身份，恢复后只启动一个当前步骤。替换接手人使用受权分配，待答问题重新投递时核对版本和范围，旧接手人的迟到回信保留为历史。 |
| 6 | 在 Verify、Review 和交接报告中先产生对回放行为的不同判断。追加一次足以解决争议的 Verify。对另一个有实质取舍的决定先检查默认建议，再按授权开启临时审议并构造平票。 | 事实查证解决问题后直接汇总。默认建议等待接受，自动策略对同一决定修订只受理一轮。临时审议关联同一个工作项。封存票数、授权裁决和适用版本可查，原工作流按决策回执处理受影响依赖。过期裁决保留在原记录中。Verify、Review、Approval 和 Delivery 各核对自己的实际证据。 |
| 7 | 在不同 Run 重复报告同一个失败并尝试换 Agent 继续。随后提交一份相关新证据。 | 同一个阻塞和决策保持统一归属。重试、用量和停滞计数跨 Run 可查，达到限额后留下负责人与恢复条件。收到新证据时重新判断剩余预算和可继续的步骤。 |
| 8 | 日/周调度在事务提交前或提交后回复前崩溃，重启并重放同一个 `automationId + scheduledFor`。 | 错过时段策略仅作用于未受理时段。已提交时段返回同一回执和轮次或跳过理由，既有轮次按原截止时间恢复。以数据库记录和实际启动计数核对全部效果。 |
| 9 | 客户端在状态已持久化、回复尚未到达时断开，随后从原游标或当前快照接回。 | 两端可以核对简报、当前计划、消息、交接、票数和决定。重发复用原逻辑回执，实际派发计数以原 Workflow 受理记录为准。 |
| 10 | 一个 Work Item 同时有 P02、QA、临时审议、静默 Automation 和待投递 Delivery。用户提交 pause，随后 Daemon 重启，再提交 resume。 | pause 先挡住所有新准入，原所有者分别安全收尾。unknown effect 和旧 Plan hold 保留。resume 只恢复当前可准入步骤，不重复派发独立 effort。 |
| 11 | 候选修改测试选择器和断言但让同一 pnpm test 退出成功。另以冻结可信验证器运行当前候选。 | 旧验证不满足 Goal。验证器 basis、coverage 和 producer refs 可查，可信检查或新接受版本替代后才解除阻塞。人工结案单独标记。 |
| 12 | 候选版本写入 GitHub 操作回执后终止，恢复稳定版和切换前 SQLite 快照。用旧 cursor 和已撤销控制器连接。 | 恢复时旋转 store/auth epoch，旧 cursor 和撤销控制器失效。effect/receipt/revocation journal 先完成 reconciliation，同一外部效果只归属一次。 |
| 13 | 用上一版/候选版 Daemon、SDK、CLI、MCP bridge 双向连接，制造待决控制和审批后断线。 | 支持矩阵决定能否继续控制。未支持组合拒绝新副作用，原 Run、审批和收据仍能由受支持版本恢复。 |

同组回归覆盖问答互等、过期或越权、轮次关闭并发、候选漂移、必需检查仍失败、审批待处理和外部副作用结果未知。单独覆盖停止与在途指导在同一 Turn 的并发顺序、提议改动被撤回及后继计划已接受时旧输入的处理。跨 Thread 接手时，验证仅有旧 Thread 授权的客户端按原范围回放，新的执行引用和内容由相应授权决定。按授权记录工作项、阶段和接受版本、候选摘要、源证据、投递、交接、裁决、调度和派发回执，作为 G 的联合发布证据。O9 还必须完成第 10 至 13 项控制、验证、回退和兼容性回归。
