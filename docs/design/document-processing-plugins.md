# 文档处理插件边界

## 状态

设计已确认，第一阶段正在实现。当前 Desktop 仍保留 PDF 和 Office 的兼容路径，先修复 PDF worker 的打包契约并收敛重复 Canvas 依赖。文档处理插件的独立归档、目录发布和安装版验收属于后续阶段。

## 目标

Ling 的附件入口属于核心产品能力，解析器、渲染器、OCR、文档生成和桌面 Office 控制属于可选运行时。用户没有安装文档插件时，Ling 仍可以上传文件、显示文件名和大小、打开原文件，并明确提示缺少对应处理能力。

## 插件划分

| 能力 | 核心 Desktop | PDF Documents | Office Documents |
| --- | --- | --- | --- |
| 选择文件、保存附件、显示元数据 | 保留 | 不提供 | 不提供 |
| 普通文本、Markdown、CSV、JSON | 保留 | 不提供 | 不提供 |
| PDF 正文提取 | 兼容阶段保留 | 目标归属 | 不提供 |
| PDF 页面渲染、缩略图、OCR、表格 | 不提供 | 归属 | 不提供 |
| DOCX、XLSX、PPTX 基础正文读取 | 兼容阶段保留 | 不提供 | 目标归属 |
| Office 文件生成和复杂编辑 | 不提供 | 不提供 | 归属 |
| Excel 桌面控制、Apple Events、Excel COM | 不提供 | 不提供 | 归属 |

PDF 和 Office 使用两个独立插件 ID。这样用户可以只安装 PDF 能力，也可以只安装 Office 能力。现有 `official:office-documents` 继续作为 Office 桌面控制的宿主，文档解析和生成运行时逐步纳入同一插件归档。

## 运行契约

文档处理插件通过受版本约束的 `document-processing.v1` 宿主提供以下能力。

- `document:pdf:read`
- `document:pdf:render`
- `document:pdf:ocr`
- `document:office:read`
- `document:office:write`
- `document:office:excel-live`

Daemon 只传递经过附件路径校验、大小限制和工作区授权的请求。插件返回正文、页数、格式、截断状态和可审计的错误码。插件不能直接读取工作区外的路径，也不能绕过 Ling 的工具审批。

## 未安装和故障状态

附件 materialization 继续保留 `metadata_only`。当对应插件不存在、依赖缺失、版本不兼容或校验失败时，返回结构化状态，不把失败伪装成空正文。

| 状态 | 用户可见行为 |
| --- | --- |
| `not_installed` | 显示安装入口，原文件仍可打开 |
| `dependency_missing` | 显示缺失依赖和修复入口 |
| `incompatible` | 显示当前 Ling 与插件版本范围 |
| `ready` | 允许对应正文、预览和工具能力 |
| `failed` | 保留原始错误摘要，允许重试或回滚 |

插件安装使用现有已验签目录、SHA-256、逐文件清单、用户级缓存和两代回滚约定。启用、授权、健康状态和审计记录按工作区保存。

## 迁移顺序

1. 让 PDF worker 使用稳定的打包资源，修复打包后正文提取。
2. 将 PDF 解析器和渲染依赖移入 PDF 插件归档，核心包只保留附件入口和状态提示。
3. 将 OfficeParser、DOCX、XLSX、PPTX 生成与编辑依赖移入 Office Documents 归档，保留现有 native helper 的发布和权限边界。
4. 完成两平台归档、安装、启用、更新、回滚和真实附件回归后，切换正式 Desktop 为按需模式。

在第 4 步完成前，兼容构建保留现有内置路径。这样旧附件、旧工作区和未安装插件的用户不会因为包体迁移而丢失正文读取能力。

## 体积验收口径

体积同时记录压缩归档和解包后的常规文件。PDF 的重复 Skia 只计一次，Node/Bun、Office helper、Electron 和 GStack 分别列项。预估以同一 source SHA 的 macOS arm64 和 Windows x64 配对构建为准，不能用开发机 `node_modules` 大小替代安装包证据。
