# 文档处理插件边界

## 状态

设计已确认并完成源码接入。Daemon 的生产 bundle 不再静态携带 PDF/Office 解析和生成库，独立 runtime 通过 `ling.document-processing.v1` 子进程协议按需加载。源码开发保留同一 runtime 的进程内兼容路径，便于测试和本地开发；packaged Desktop 只允许已验签的插件 runtime。

## 目标

Ling 的附件入口属于核心产品能力，解析器、渲染器、OCR、文档生成和桌面 Office 控制属于可选运行时。用户没有安装文档插件时，Ling 仍可以上传文件、显示文件名和大小、打开原文件，并明确提示缺少对应处理能力。

## 插件划分

| 能力 | 核心 Desktop | PDF Documents (`official:pdf-documents`) | Office Processing (`official:office-processing`) | Office Documents (`official:office-documents`) |
| --- | --- | --- | --- | --- |
| 选择文件、保存附件、显示元数据 | 保留 | 不提供 | 不提供 | 不提供 |
| 普通文本、Markdown、CSV、JSON | 保留 | 不提供 | 不提供 | 不提供 |
| PDF 正文提取 | 兼容阶段保留 | 归属 | 不提供 | 不提供 |
| PDF 页面渲染、缩略图、OCR、表格 | 不提供 | 归属 | 不提供 | 不提供 |
| DOCX、XLSX、PPTX 基础正文读取 | 兼容阶段保留 | 不提供 | 归属 | 不提供 |
| Office 文件生成和复杂编辑 | 不提供 | 不提供 | 归属 | 不提供 |
| Excel 桌面控制、Apple Events、Excel COM | 不提供 | 不提供 | 不提供 | 归属 |

文档处理运行时与 Office 桌面驱动使用三个独立身份：`official:pdf-documents` 只负责 PDF 解析运行时，`official:office-processing` 负责 Office 解析、生成和编辑运行时，`official:office-documents` 只负责 Apple Events、Excel COM 和桌面 Office helper。安装或启用其中一个不会自动安装或启用另外两个，避免宿主缓存指针和权限边界互相覆盖。

## 运行契约

文档处理插件通过受版本约束的 `ling.document-processing.v1` 宿主逐步提供以下能力。共享类型位于 `packages/contracts/src/document-processing.ts`；当前 worker 已实现的能力只有带“已实现”标记的三项，其余是后续兼容能力，不应在当前健康检查中宣称可用。

| 能力 | 状态 |
| --- | --- |
| `document:pdf:read` | 已实现 |
| `document:pdf:render` | 设计保留，未实现 |
| `document:pdf:ocr` | 设计保留，未实现 |
| `document:office:read` | 已实现 |
| `document:office:write` | 已实现 |
| `document:office:excel-live` | 由现有 Office driver 负责，未纳入本 runtime |

Daemon 只传递经过附件路径校验、大小限制和工作区授权的请求，并在发送前解析为稳定的规范路径或内存快照。插件返回正文、页数、格式、截断状态和可审计的错误码；插件进程仍以本地用户身份运行，正式包的签名、缓存校验和最小环境变量边界是信任根，不能把协议本身当作操作系统沙箱，也不能绕过 Ling 的工具审批。

## 未安装和故障状态

附件 materialization 继续保留 `metadata_only`。当对应插件不存在、依赖缺失、版本不兼容或校验失败时，返回结构化状态，不把失败伪装成空正文。packaged Desktop 中，解析和生成请求不会走进程内兼容路径；用户须先在插件目录中安装并启用对应 runtime。

| 状态 | 用户可见行为 |
| --- | --- |
| `not_installed` | 显示安装入口，原文件仍可打开 |
| `dependency_missing` | 显示缺失依赖和修复入口 |
| `incompatible` | 显示当前 Ling 与插件版本范围 |
| `ready` | 允许对应正文、预览和工具能力 |
| `failed` | 保留原始错误摘要，允许重试或回滚 |

插件安装使用现有已验签目录、SHA-256、逐文件清单、用户级缓存和两代回滚约定。启用、授权、健康状态和审计记录按工作区保存。

## 迁移顺序

1. 稳定的 `ling.document-processing.v1` worker、健康检查和请求响应边界已实现。
2. PDF 解析器、Canvas 运行库和 worker 已移入 PDF Documents 插件归档。
3. OfficeParser、DOCX、XLSX、PPTX 解析与生成已移入 Office Processing 插件归档；Office Documents 的 native helper、桌面权限和发布边界保持独立。
4. 归档脚本已生成 macOS arm64 与 Windows x64 产物。当前归档是开发候选，正式发布仍需接入签名目录、线上 catalog、安装版真实附件回归和干净主机验收。

未安装插件时，附件入口和元数据仍可用，正文 materialization 返回结构化的 runtime unavailable 状态。开发和测试环境继续使用同一 runtime 的兼容执行路径，旧工作区不会因为包体迁移而改变数据格式。

## 体积验收口径

体积同时记录压缩归档和解包后的常规文件。PDF 的重复 Skia 只计一次，Node/Bun、Office helper、Electron 和 GStack 分别列项。预估以同一 source SHA 的 macOS arm64 和 Windows x64 配对构建为准，不能用开发机 `node_modules` 大小替代安装包证据。
