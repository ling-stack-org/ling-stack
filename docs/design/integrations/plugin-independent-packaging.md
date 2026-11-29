# 独立插件打包与分发

## 状态

插件包按运行时职责独立维护。当前主仓已提供 PDF Documents 与 Office Processing 的双平台开发候选归档，Office Documents、Chrome 和 Cua Driver 仍分别维护其 native/扩展源码与发布流程。Desktop 也提供两平台瘦包供手动试用。官方插件目录待发布，所需的 macOS Developer ID 签名和公证、Windows Authenticode 签名及 Cua Driver 完整性目录签名尚未就绪。Desktop 默认使用兼容打包，待正式签名资产和官方目录通过安装版验收后切换。

gstack 的上游安装、运行时接入和内置版迁移由 [gstack 可选插件设计](gstack-optional-plugin.md) 记录，状态为提案。

gstack 的上游安装、运行时接入和内置版迁移由 [gstack 可选插件设计](../agents/gstack-optional-plugin.md) 记录，状态为提案。

| 插件 | 独立仓库职责 | Ling 主仓职责 |
| --- | --- | --- |
| Office Documents (`official:office-documents`) | Apple Events 与 Excel COM helper、原生构建和发布文档 | 文件级 Office 工具、审批、`ling.office.driver.v1` 宿主、恢复和界面 |
| Office Processing (`official:office-processing`) | OfficeParser、DOCX/XLSX/PPTX 解析、生成和编辑 runtime 归档 | 附件入口、`ling.document-processing.v1` 宿主、权限和状态 |
| PDF Documents (`official:pdf-documents`) | PDF.js、页面渲染、OCR、PDF worker 和 macOS/Windows runtime 归档 | 附件入口、`ling.document-processing.v1` 宿主、权限和状态 |
| [Ling for Chrome](https://github.com/ling-stack-org/ling-plugin-chrome-browser) | Manifest V3 扩展、Rust Native Host、Chrome Web Store 文档和资产 | Native Messaging 注册、受信任主机路径、配对、工具授权和会话 |
| [Cua Driver](https://github.com/ling-stack-org/ling-plugin-cua-driver) | 上游版本和补丁、provider 构建、复现与提升证据、第三方许可 | Desktop 进程监督、平台信任、审批、租约和系统权限 |

## 包与目录

官方插件包是 `.ling-plugin.zip`，包含 `.ling-plugin/plugin.json`、`.ling-plugin/checksums.json` 和 `.ling-plugin/provenance.json`。manifest 固定插件 ID、版本、artifact ID、平台和架构。包内运行文件、许可证及其他载荷逐项记录 SHA-256。

Desktop 通过 daemon 从 `official-plugin-catalog` 分支读取 `catalog.json` 与 `catalog.sig`，使用内置 Ed25519 目录公钥验签。daemon 按 Ling 版本、系统、架构和渠道选择包。下载使用 HTTPS，GitHub Release 跳转限定在其资产服务。daemon 校验归档大小、SHA-256 和独立的包签名。原生包另有运行文件清单签名，Desktop 可离线复验。

`LING_PLUGIN_CATALOG_FILE`、自定义 catalog URL、公钥和本地 artifact 目录仅用于源码开发与测试。packaged Desktop 会清除这些环境覆盖并拒绝进程内传入覆盖，固定使用官方 catalog URL、内置 catalog 公钥和内置 artifact 公钥验证原生缓存。

## 原生运行时

daemon 验证归档签名后解压到暂存目录，校验 ZIP 路径、逐文件摘要、manifest 身份和版本兼容性，再将原生包发布到用户级缓存。

```text
~/.ling-stack/plugins/cache/host/official-remote/<plugin>/<version>/<platform>/<arch>/<digest-prefix>/
~/.ling-stack/plugins/cache/host/current/<plugin>.json
```

选择记录在同一次原子替换中保存当前版本与上一版本。回滚前复验包、平台和 Ling 版本。用户正常退出再启动 Ling 时，Desktop 离线验证选中版本的运行文件并接管新进程。工作区读取同一用户级签名包的版本和回滚状态，各自保存插件启用状态、授权和审计。首次安装包后仍需在工作区启用插件。

Office helper 和 Chrome Native Host 优先使用通过验证的缓存，兼容构建可使用包内资源。Cua Driver 的按需模式由 Desktop 包提供运行信任策略。它沿用平台代码签名、系统权限、交互会话、进程隔离和租约检查。Cua Driver 无缓存时保留 Desktop 管理边界，外部进程无法取得该托管运行权。

Desktop 保留最多两代已验证的 GStack 运行时。两代占满缓存时，Desktop 启动并按任务与工作区记录的摘要解析已有运行时。第三代包的快照发布延后，未初始化的工作区也会等待。旧版 Desktop 可读取同一缓存。回收前需要确认 repo-local 工作区、可回滚的快照及冻结任务的引用，当前没有完整的回收依据。未知目录、篡改、未完成写入和校验失败仍会阻止启动。[GStack 资源保留约定](../agents/gstack-bundled-client-upgrade.md#source-publication-and-upgrade)

## 发布

- `GET /plugins/catalog` 获取已验签的目录及匹配本机平台、架构和 Ling 版本的官方包。
- `POST /plugins/:id/install-remote` 安装初始版本或更新到指定版本。
- `POST /plugins/:id/check-update` 返回当前版本和最新匹配版本。
- `POST /plugins/:id/rollback` 复验并恢复缓存的上一版本。

`scripts/plugins/package-plugin.mjs` 与 `generate-catalog.mjs` 提供本地开发工具。生产者仓库发布固定版本。主仓的 Official plugin catalog 工作流使用 `LING_PLUGIN_ARTIFACT_PRIVATE_KEY` 和 `LING_PLUGIN_CATALOG_PRIVATE_KEY`。在 `main` 选择 `verify-keys` 可预检这两把私钥与客户端内置公钥是否匹配。

默认的 `assemble` 操作从每个固定 Release 下载两个平台 ZIP 和同名的 `.zip.json` 清单。清单须声明 `stable` 渠道，且资产地址、大小、摘要和 Ling 版本约束须与审核输入和包内 manifest 一致。工作流复核包内容后生成签名并上传目录产物。传入 `publish=true` 时，工作流将目录及其签名写入同一分支提交。`sources` 输入采用以下格式。[目录工作流](https://github.com/ling-stack-org/ling-stack/actions/workflows/plugin-release.yml)

```json
{
  "official:pdf-documents": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:office-processing": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:office-documents": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:chrome-browser": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } },
  "official:cua-driver": { "tag": "vX.Y.Z", "sourceSha": "<commit>", "sha256": { "darwin-arm64": "<digest>", "win32-x64": "<digest>" } }
}
```

发布记录应包含平台签名、实际运行、第三方许可及源码证据。Cua Driver 只接受对应平台已提升的锁定构建和生产签名载荷，并随包保存 seal、锁文件和许可证。Windows 还需要经过验证的完整性 catalog。

## 候选构建证据

- 使用隔离用户配置、本地开发目录和临时包签名，Office 候选在真实 daemon 中通过首次安装、更新、重新读取和离线回滚。macOS helper 在三个阶段均响应 `driver_status`。更新测试使用同一 helper 的另一归档版本。macOS 候选 helper 的预检识别到 Excel 16.91 正在运行，并返回 `permission_required`。签名版仍需经过系统 Automation 授权和实际工作簿操作验收。自动化回归覆盖空工作区安装、跨工作区显示和回滚、保留工作区启用状态，以及缓存篡改拒绝。
- Ling for Chrome 的 macOS 候选包在真实 Chrome 的隔离配置中验证了 Native Messaging 自动连接、全部六项浏览器工具、暂停恢复以及禁用后重新启用。Chrome Web Store 发布的 0.1.2 与候选归档的可执行代码及弹窗文件逐项一致，差异在四个图标、更新地址和商店元数据。商店安装的扩展仍需和正式签名的 Native Host 一起验收。[Chrome 候选构建](https://github.com/ling-stack-org/ling-plugin-chrome-browser/actions/runs/45081594739) · [Chrome Web Store](https://chromewebstore.google.com/detail/ling-for-chrome/mbmlnnfhebclljonhedpjghbhibfapei)
- Cua Driver 的独立复核根据四个原始归档核对了源码提交、补丁、二进制摘要和两平台锁。新锁在四台独立 runner 上完成原生重建与 MCP 探针，macOS 的 7 个稳定文件和 Windows 的 8 个稳定文件分别逐项一致。Windows 探针覆盖 Medium 完整性、状态目录用户 ACL、链接拒绝和配置持久化。发布文档记录这批签名前产物的来源和后续平台签名步骤。[Cua Driver 发布文档](https://github.com/ling-stack-org/ling-plugin-cua-driver/blob/main/docs/RELEASE.md)
- Cua Driver 的原生工作流可从两份已复验的构建生成签名前归档，随附锁和载荷的 SHA-256 回执。独立仓的 `seal:release` 从正式签名和已审核的锁生成 provider seal，打包时复验 seal 和平台签名。Windows 还验证完整性目录覆盖可执行文件和 seal。[签名前归档](https://github.com/ling-stack-org/ling-plugin-cua-driver/pull/8) · [Seal 生成](https://github.com/ling-stack-org/ling-plugin-cua-driver/pull/9)

### 独立插件开发预发布

下载前可在各 Release 查看源码提交、平台签名状态和校验文件。下表记录发布归档的字节数，GitHub 资产大小和 SHA-256 均与本地发布归档一致。

| 预发布 | 归档 | macOS arm64（字节） | Windows x64（字节） |
| --- | --- | ---: | ---: |
| [Office Documents v0.1.0-dev.1](https://github.com/ling-stack-org/ling-plugin-office-documents/releases/tag/v0.1.0-dev.1) | `.ling-plugin.zip` | 61,262 | 29,514,899 |
| [Ling for Chrome v0.1.1-dev.1](https://github.com/ling-stack-org/ling-plugin-chrome-browser/releases/tag/v0.1.1-dev.1) | `.ling-plugin.zip` | 290,624 | 189,875 |
| [Cua Driver v0.2.0-dev.1](https://github.com/ling-stack-org/ling-plugin-cua-driver/releases/tag/v0.2.0-dev.1) | 签名前 `.tar.gz` | 6,690,425 | 7,140,210 |

Office 和 Chrome 的开发包供源码环境试用。Cua Driver 提供双平台签名前归档，供构建复现和签名准备。正式目录使用带平台签名的稳定版资产。

### Desktop 安装包对照

旧版 0.6.1 配对构建均从 `14be1bdebd3d295a4f822981ae8cc18a32b9dd51` 构建，使用 Electron 45.3.1。各 runner 独立生成资源清单。Windows 候选未签名，macOS 候选使用 ad-hoc 签名。四个开发包均未包含正式 Cua Driver provider。[0.6.1 兼容包](https://github.com/ling-stack-org/ling-stack/actions/runs/45187207804) · [0.6.1 瘦包](https://github.com/ling-stack-org/ling-stack/actions/runs/45187216178)

| 平台和产物 | 兼容包（字节） | 瘦包（字节） | 减少 |
| --- | ---: | ---: | ---: |
| Windows x64 EXE | 788,970,364 | 743,359,378 | 45,610,986（5.781%） |
| Windows x64 解包后常规文件 | 2,667,154,374 | 2,531,662,583 | 135,491,791（5.080%） |
| macOS arm64 DMG | 794,378,186 | 793,969,911 | 408,275（0.051%） |
| macOS arm64 ZIP | 787,617,589 | 787,220,728 | 396,861（0.050%） |
| macOS arm64 解包后常规文件 | 2,213,099,697 | 2,212,017,079 | 1,082,618（0.049%） |

逐文件对照显示，瘦包移出的独立插件资源在 Windows 共 67,934,412 字节，在 macOS 共 874,891 字节。总差值还计入 `app.asar` 等文件的变化。两种模式各自完成 GStack 构建，资源清单摘要不同，Windows 和 macOS 分别有 17 项和 15 项 GStack 文件的摘要不同，两组 GStack 的总字节数相同。

### 0.6.2-alpha.1 同源配对构建

提交 `b258ac2215f1f3ca59dd670563b11f7451af0e7e` 的兼容包和瘦包均通过 GitHub Actions 双平台构建。瘦包移除 Office Documents helper、Chrome Native Host 和扩展 ZIP 的构建及分发材料。Windows Setup 从 789,295,466 字节降至 742,869,440 字节，减少 46,426,026 字节（5.882%）。macOS DMG 从 794,938,380 字节降至 794,464,137 字节，减少 474,243 字节（0.060%）。macOS ZIP 从 788,124,669 字节降至 787,640,821 字节，减少 483,848 字节（0.061%）。

解包后的 Windows 常规文件从 2,669,022,013 字节降至 2,528,504,971 字节，减少 140,517,042 字节（5.265%）。macOS 常规文件从 2,214,969,183 字节降至 2,213,790,273 字节，减少 1,178,910 字节（0.053%）。分发材料从 Windows 68,020,557 字节降至 63,107,540 字节，macOS 从 46,004,066 字节降至 45,915,927 字节。两种模式均通过 macOS arm64 DMG 复制启动、Windows x64 安装、同版本覆盖安装和卸载。瘦包构建没有切换默认打包。[0.6.2 配对构建](https://github.com/ling-stack-org/ling-stack/actions/runs/45851832576) · [0.6.2 瘦包](https://github.com/ling-stack-org/ling-stack/actions/runs/45851628780)

两种模式的完整资产摘要、分发材料文件数和安装回执见[配对构建证据](../../release/evidence/desktop-on-demand-paired-build-20261127.json)。这批构建的官方签名目录运行时仍未验收，默认打包保持兼容模式。

四组均在隔离配置下通过资源鉴权、连接 Desktop 自有 daemon、加载主窗口和正常退出。Windows 两组还通过安装、同版本覆盖安装和卸载。macOS 两组从已校验的 DMG 复制应用后冷启动。兼容包与瘦包的资源鉴权用时在 Windows 分别为 78.603 和 114.198 秒，在 macOS 分别为 84.168 和 141.566 秒。交互界面、正式插件调用和已有配置迁移仍待签名版验收。

早期 macOS runner 的完整启动在资源准备阶段超时。同批 DMG 的 daemon-only 探针记录了兼容包与瘦包的资源鉴权用时，分别为 115.672 和 136.420 秒，均超过原先的 60 秒上限。当前 macOS 和 Windows 安装版为资源鉴权预留 180 秒，收到鉴权回执后有独立的 20 秒服务就绪时限。[测量运行](https://github.com/ling-stack-org/ling-stack/actions/runs/45177615505)

瘦包插件索引修复提交 `b60f0c396` 的 macOS arm64 和 Windows x64 开发包均通过归档校验与安装启动。Windows 还通过同版本覆盖安装及卸载。[候选构建复验](https://github.com/ling-stack-org/ling-stack/actions/runs/45293564788/attempts/2)

提交 `fb48a9142201cd991a5e7a5e1848088199ca8aea` 的 0.6.1 瘦包通过归档核对和隔离启动。macOS arm64 从 DMG 复制应用后连接自有 daemon、加载主窗口并正常退出。Windows x64 同时通过安装、同版本升级和卸载。该候选的 DMG 为 794,456,589 字节，EXE 为 743,606,765 字节。[0.6.1 开发候选](https://github.com/ling-stack-org/ling-stack/actions/runs/45677797080)

### Desktop 开发预发布

`v0.6.2-alpha.1` 的双平台瘦包由 GitHub Actions 从 `cf8f0b183349f5a34e66bafade0e0a6f37d56767` 构建。macOS arm64 DMG 为 794,517,399 字节，ZIP 为 787,671,659 字节，Windows x64 Setup 为 743,682,530 字节。两个平台的下载及 SHA-256 校验文件在同一条 Release 提供。[Desktop 预发布](https://github.com/ling-stack-org/ling-stack/releases/tag/v0.6.2-alpha.1) · [双平台构建](https://github.com/ling-stack-org/ling-stack/actions/runs/45796383293)

macOS 使用 ad-hoc 签名，已验证从 DMG 复制应用、启动并连接 Desktop 自有 daemon，以及正常退出。Windows Setup 未签名，已验证安装、启动、同版本覆盖安装和卸载。两平台均验证了 GStack 浏览器组件的首次下载和缓存复用。人工界面交互、模型、Excel、Computer Use 及正式插件目录的下载、启动、更新和回滚仍待验收。

### macOS 已有配置切换

macOS arm64 使用同一隔离用户目录，从 `14be1bdeb` 的兼容开发包切到 `b60f0c396` 的瘦包。两次均连接 Desktop 自有 daemon、加载主窗口和正常退出。切换前后，主工作区保持 Office 和 Chrome 启用，第二工作区保持 Office 禁用。MCP 绑定、工作区写入审批和已有插件启停事件也通过了切换前后对照。瘦包使用构建保留的诊断 DMG，镜像和应用的 ad-hoc 签名均通过本机校验。[修复和验证记录](https://github.com/ling-stack-org/ling-stack/pull/808)

另一份隔离配置按兼容包 → 瘦包 → 兼容包 → 瘦包的顺序完成四次启动、三次切换。四次均连接 Desktop 自有 daemon、加载主窗口并正常退出。最后两次启动时，两代 gstack 资源均已留存。主工作区启用 Office 和 Chrome，第二工作区禁用 Office。三次切换后的启停状态、MCP 绑定、写入审批和既有插件事件 ID 均与首次启动后的状态一致。[两代资源迁移证据](../../release/evidence/macos-plugin-profile-two-generations-20261124.json)

这次复验使用 ad-hoc 签名的开发包。两代 gstack 资源已占满缓存时，Desktop 会保留两代已验证运行时并延后第三代 gstack 的快照发布，已有技能绑定仍可恢复，其他缓存异常仍会阻止启动。针对该路径的 daemon 回归覆盖了第三代延后和两代绑定恢复。正式签名版仍需覆盖该情形。

macOS arm64 使用同一隔离配置依次启动 `14be1bdeb` 兼容包、`b60f0c396` 瘦包和 `1e015ff2` 瘦包。三份应用均从校验过的 DMG 复制安装。两代 GStack 占满缓存后，第三份应用连接自有 daemon、加载主窗口并正常退出。两个工作区各 114 条技能快照通过逐项对照，插件启停、审批、审计事件和 MCP 绑定均得到保留。第三代 GStack 快照延后发布。[第三代 DMG 构建](https://github.com/ling-stack-org/ling-stack/actions/runs/45705368169)

`v0.6.2-alpha.1` DMG 通过了跨版本迁移。以 `14be1bde` 的 0.6.1 兼容包建立两个隔离工作区，依次切到 `b60f0c39` 的 0.6.1 瘦包和预发布瘦包。三次均从已校验的 DMG 安装，应用通过 ad-hoc 签名校验、连接 Desktop 自有 daemon、加载主窗口并正常退出。预发布版本保留了插件启停、工作区写入审批、审计事件、MCP 绑定和两个工作区各 114 条技能快照。两代 GStack 继续留存，第三代延后发布。[预发布迁移证据](../../release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json)

### Windows 已有配置切换

Windows x64 在隔离 runner 上先把 `14be1bdeb` 的 0.6.1 兼容包安装到自定义路径，再用 `b60f0c396` 的 0.6.1 瘦包沿注册路径覆盖安装。两次安装后的文件均匹配对应候选包的完整校验清单，两版 Desktop 均连接各自启动的 daemon、加载主窗口并正常退出。

覆盖安装后，主工作区仍启用 Office 和 Chrome，第二工作区仍禁用 Office。MCP 绑定、两个工作区的写入审批以及已有插件启停事件均与切换前一致。卸载清理了测试安装目录。[Windows 迁移验证](https://github.com/ling-stack-org/ling-stack/actions/runs/45317805635)

Windows x64 又用同一隔离配置依次安装了 `14be1bdeb` 兼容包、`b60f0c396` 瘦包和 `97ec6701` 瘦包。第三次启动时，两代 GStack 已占满缓存。Desktop 连接自有 daemon、加载主窗口并正常退出，两个工作区的已发布和归档技能快照及插件配置均通过前后对照。第三代快照延后发布，最后一次卸载清理了安装目录。[三代安装复验](https://github.com/ling-stack-org/ling-stack/actions/runs/45671212385)

同一三阶段流程再用公开的 `v0.6.2-alpha.1` Setup 作为第三份安装包。0.6.1 兼容包以自定义路径安装，两次升级沿注册路径覆盖。三份安装的文件均匹配各自的包校验清单，Desktop 均连接自有 daemon、加载主窗口并正常退出。预发布版本保留了插件启停、工作区写入审批、审计事件、MCP 绑定和两代 GStack 的技能快照，卸载清理了测试安装目录。[Windows 预发布迁移验证](https://github.com/ling-stack-org/ling-stack/actions/runs/45845999418) · [两平台迁移证据](../../release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json)

## 瘦包对照和切换

1. 在相同的已独立审核源码提交和工具链上，分别构建兼容基线和 `LING_PLUGIN_EXTERNAL_ONLY=1` 的瘦包。仍需通过平台原有的 Desktop 发布前置检查。
2. Cua Driver 独立运行验证另设 `LING_CUA_DRIVER_CATALOG_MANAGED=1`。macOS 从发布环境读取 `LING_CUA_DARWIN_EXPECTED_TEAM_ID`。Windows 读取 `LING_CUA_PROVIDER_SIGNER_SUBJECT`、`LING_CUA_PROVIDER_SIGNER_SHA256`、`LING_CUA_CATALOG_SIGNER_SUBJECT` 和 `LING_CUA_CATALOG_SIGNER_SHA256`。这些信息属于 Desktop 的生产 provider 信任策略。
3. 在 macOS arm64 和 Windows x64 安装版验证离线启动和已有配置迁移。每个平台从官方签名目录首次下载 Office、Chrome 和 Cua Driver，重启 Desktop 后分别执行 Excel 工作簿操作、Chrome Native Messaging 操作和 Computer Use 操作。macOS 的 `office-local.node` 由 Desktop 的文件级 Office 能力使用，适用同一套独立审查。
4. 每个插件用第二个已签名版本验证更新，重启后检查实际运行的版本。断网回滚并重启，复验上一版本的实际调用及工作区配置。记录目录提交、平台签名、实际运行文件的版本和 SHA-256、首次下载大小、DMG 和 EXE 字节数。Desktop 包报告提供 `pluginMode` 与 `installedPayloadBytes`。
5. 平台验收通过后切换默认打包，清理三个插件的重复原生构建、资源和源码，更新 Desktop 发布说明。
