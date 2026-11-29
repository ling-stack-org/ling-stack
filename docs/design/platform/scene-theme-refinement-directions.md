# Breeze、Ocean、Night 主题细化方向与实施记录

> 2026-10-28 修订：此前完成记录仅证明背景、基础配色与功能检查。本轮已按用户授权完成共享组件统一和 Night/Ocean/Journey 组件精修的本机实现与验证；组件外观以[共享组件合同](../clients/component-theme-presentation.md)、[实施方案](../clients/plans/component-theme-presentation-implementation-plan.md)和[验证记录](../clients/plans/component-theme-presentation-validation.md)为准，仍待用户美术复核。下文保留历史证据。

状态：2026-10-28 用户确认 Night 采用“山谷眺望 · Titanfall 2”，已接入并通过本机专项检查；Ocean 夏日漫画已在本机实施并验证。用户已同意“成年女性角色、比基尼、碧海蓝天”的漫画方向，并明确更换参考图中的娜美形象。此前三套全实拍及空海滩方向已被纠正；本轮插画与 UI 检查单独记录。

关联：[官方主题系统](../clients/ui/themes/README.md)、[统一主题合同](../clients/theme-background-motion-contract.md)、[阅读与播放合同](../clients/plans/theme-background-hardening-plan.md)、[Journey 组件适配方案](plans/ling-journey-ui-adaptation-implementation-plan.md)。

## 目标与现状

Breeze、Ocean、Night 原有简易 SVG 场景目前已替换为完整图片，并同步调整语义配色和共享材质。目标保留“两浅一深”的结构，分别覆盖清新森林、海边开阔和山谷机甲三种工作氛围。Breeze 按用户 WorkBuddy 参考改为天空森林插画；Night 改为用户确认的山谷机甲游戏美术，Ocean 已改为现成的夏日漫画插画，不再沿用“三套全实拍”的方向。

采用方向为 **Breeze · 森灵晴空、Ocean · 夏日海风、Night · 山谷眺望**。继续使用既有 theme ID，保留偏好与选择记录；产品主题名称仍为 Ling Breeze / Ocean / Night。

## Breeze 森灵晴空实施切片（2026-10-28）

用户否决写实森林和上一张 StockCake 候选后，直接上传并指定了森林晴空 PNG：左上树枝、右侧飞鸟、中央浅蓝天空留白和下方花草树林。当前直接使用这张 5708×3212 图，完整无损导出 `forest-sky-v3.webp` 和 640×360 同源缩略图，不裁切母图、不放大、不生成或叠加元素；页面继续使用共享 cover/焦点规则。实际输入像素不等同于独立核实的创作母版，原作者与公开分发许可未确认，不沿用旧候选的 CC0。来源与处理见 [v6 清单](../../../apps/web/public/themes/scene-themes-v6.sources.json)。

> 2026-10-29 更新：`forest-sky-v3.webp` / `forest-sky-v3-thumb.webp` 为外部来源不明图片，已从仓库删除并停止使用；Breeze 改用本项目自研生成的 `forest-clearing-v1.webp`，见下一节。

## Breeze 自研背景替换（2026-10-29）

原 Breeze 背景来自用户提供的森林插画，作者与公开分发许可始终未能确认，不适合长期作为开源仓库自带资源。本轮用内置图像生成工具自研一张同气质新图：左上白桦树干与拱形叶枝入画、左上天空一小群白鸟、中央约 60–70% 保持极淡薄雾天空作为正文与 Composer 的留白、中景分层针叶林与远山薄雾、底边白雏菊/三叶草/蓝色小花的花草甸带、右侧逆光草坡与一条淡土路。

导出 `forest-clearing-v1.webp`（1672×941，317870 bytes，质量 92，原生像素不放大）与 640×360 同源缩略图（51878 bytes）。无人物、无文字、无水印、无签名。生成工具、完整提示词、负面约束与哈希见 [v7 清单](../../../apps/web/public/themes/scene-themes-v7.sources.json)。新图属于本项目原创生成资产，随主题代码以仓库许可分发。

UI 从偏黄橄榄改成浅天空蓝底、鼠尾草侧栏、奶白 Composer、柔绿选中态与深绿控件。Composer 20px、导航 10px、快捷入口 20px、控件 10px、卡片/菜单 14px、Dialog 20px；消息、引用、代码标题、表头和浮层使用同一浅绿层次，不加竖条、四角线或底线装饰。语义 manifest 与官方 CSS 同步，继续由共享组件消费。合同、B0–B4 实施与验证分别见[组件合同](../clients/component-theme-presentation.md)、[实施方案](../clients/plans/component-theme-presentation-implementation-plan.md)、[验证记录](../clients/plans/component-theme-presentation-validation.md)。

保留 `ling-breeze` / `forest-breeze` / profile、每主题偏好和用户媒体优先级，不改模型、数据库、服务、Logo、布局与其余主题。原实拍图、被否决的 StockCake 图及 v2–v5 清单保留作历史来源。背景按用户指定落实，配套 UI 仍按实际页面复核，自动测试不代表整体美术定稿。

## Night 山谷机甲实施切片（2026-10-28）

用户已明确选用“山谷眺望 · Titanfall 2”，替代雨夜书窗和未通过的机甲候选。本节为当前 Night 合同；下文旧雨窗/观星提案只保留历史。

1. **素材与构图**：使用用户确认的 [Titanfall 2 Deluxe Edition 山谷宣传图](https://stash.games/games/titanfall-2-deluxe-edition)，[IGDB 图片](https://images.igdb.com/igdb/image/upload/t_1080p_2x/sc828n.jpg)。保持左侧机甲、右侧山谷原构图；完整静态图片，不镜像、不生成、不叠加角色。下载后核对实际像素，不把 CDN 输出像素等同于原生 4K；导出版本化 WebP 与同源缩略图，保留旧雨窗供回滚。
2. **UI 合同**：保留深色方案，改为钢铁石墨基础、暖灰内容层、夕照铜金主操作/选中/焦点；正文/代码/输入框清晰实底，侧栏轻透、菜单/Dialog 实底。业务状态保留语义色，不新增机甲装饰或点击动画。
3. **模块与状态**：`SceneArtwork.tsx` 更新 Night 资源与主题卡取景；`ling-night.ts` 和 `built-in-themes.css` 同步语义 token、材质、阴影与桌面颜色。维持 `ling-night` / `midnight-aurora` / presentation ID；无 API、类型、schema 迁移，不增加 feature 路由特判。自定义媒体与每主题参数优先级沿用共享实现，保留原 Logo、其余主题、模型、工作区与会话。
4. **来源边界**：新建 v4 来源清单记录源/导出尺寸、体积、SHA-256 和处理命令。游戏美术权利仍属原权利人，只落实本地选用；公开分发许可尚未确认，不能套用主题代码的 MIT 或标为 CC0。
5. **验收顺序**：先资源/配色，再 UI 包构建和对比度，随后 Chromium 专项覆盖首页、管理页、设置、菜单、普通/频道/私聊正文；最后复用 IAB 查看实际 Vite 与既有数据服务并截图。夹具测试与真实用户数据证据分开，不能声称完成模型或 Desktop 签名发布验收。

## 三套推荐方向

| 主题 | 场景构图 | 色彩与 UI 材质 | 工作氛围 |
|---|---|---|---|
| Breeze · 森灵晴空 | 浅蓝天空留白、边缘树叶和下方草坡；现成森林插画，整体参考用户提供的 WorkBuddy 图 | 鼠尾草绿侧栏和柔绿选中面，奶白 20px 圆角输入框与浅绿工具栏，深绿操作和焦点，清晰实底阅读层与浮层 | 清新、通透、明亮的日间森林 |
| Ocean · 夏日海风 | 完整的夏日漫画海滩：更换为长发、碎花泳装的成年女性形象，人物在右侧，海浪、云层与人物一体绘制；不使用娜美或独立人物叠加 | 海盐白、浅青蓝与深海文字，珊瑚色主操作与焦点；浅青玻璃侧栏、暖白输入框、清晰实底菜单和阅读层 | 明亮、轻松、有角色陪伴感 |
| Night · 山谷眺望 | 完整 Titanfall 2 山谷图，机甲在左、右侧层叠山谷云海；维持用户确认的原构图 | 钢铁石墨、山谷暖灰、夕照铜金操作/选中/焦点，实底正文与浮层 | 沉稳、开阔，有机甲陪伴感 |

选用现成图片，不再使用 imagegen。Breeze 采用清新森林插画，Ocean 采用精细夏日漫画，Night 采用用户确认的山谷机甲游戏图。停止沿用初版 SVG 几何树木、波浪、机器人叠加。Ocean 的验收同时看卡通美术质量和 UI 整体协调，不能仅凭海天留白构图就认定接近 WorkBuddy。当前来源及导出摘要记录在 [v6 场景来源清单](../../../apps/web/public/themes/scene-themes-v6.sources.json)，此前 Ocean 实拍记录保留在 [v2 照片清单](../../../apps/web/public/themes/photographic-scenes-v2.sources.json)。

Breeze/Ocean 构图按当前工作区优化（Night 保留用户选定的左侧机甲原构图）：侧栏所在左侧和中央正文区保持平静，主景细节集中在边缘及右侧；明亮场景不以强光穿过主要文字区。以静态 WebP 提供背景与同源缩略图，整张图不再叠加独立角色。Ocean 的卡通要求属于本轮范围；先展示现成插画候选和来源，再确定可用于项目分发的素材，并制作整页效果供用户确认。

### Ocean 插画参考筛选（2026-10-27）

- 用户最新选择为带成年女性角色的夏日漫画海滩，要求更换娜美形象；下列空海滩仅作为已否决方向的历史参考。
- [hazarq · Beach](https://booth.pm/ja/items/5402563)：作者现成的海滩背景，提供日间、黄昏和夜间 4K 版本。云层、浪花和岸边具有完整光影层次，可作精细插画候选参考。BOOTH 页面当前标价为免费；Gumroad 同款页面显示停止领取。页面允许商业使用与修改，但禁止向第三方再分发，因此尚未判定适合随本项目源码公开分发，也未写入产品资源。
- 当前参考不是 WorkBuddy 官方原图，也不是用户已经确认的最终风格。仍需依据用户要求判断是否符合卡通感觉，不能用许可可用性或自动测试代替美术确认。

### Ocean 本次实施切片与验收

1. **素材**：选用现成的 [StockCake · Anime Beach Sunset](https://stockcake.com/i/anime-beach-sunset_4306699_1909957/)；来源站标注 AI 创作及 [CC0/public domain](https://stockcake.com/info/license)，本轮不生成新图。完整母图原生 1344×768，裁切为 1344×756 静态 WebP，不放大小图或声称 4K；同源 640×360 缩略图。大屏/高 DPR 清晰度作为明确限制保留。
2. **代码归属**：`SceneArtwork.tsx` 仅切换 Ocean 两条版本化资源路径；`ling-ocean.ts` 与 `built-in-themes.css` 同步更新海盐白/浅青蓝/珊瑚色语义 token、侧栏材质、选中与焦点、阴影。Feature 继续使用共享变量，不增加路由特判。
3. **状态与边界**：保留 `ling-ocean`、`ocean-drift`、已有 profile、背景仓库及设置 schema；没有 API、类型或数据库迁移。用户自定义背景继续优先，不清除用户媒体、模型配置、会话或工作区数据。原 Logo 与其余主题不变；不制作动态版本，不提交或合并 PR。
4. **验证**：检查主题清单与 CSS 一致、正文/操作对比度；实际解码尺寸和资源 hash 绑定到来源清单。用隔离 daemon 夹具覆盖首页、输入焦点、菜单/Dialog、插件/自动化、设置保护及普通/频道/私聊正文，复核强制颜色和窄窗回退。复用已连接浏览器查看真实页面并截图，区分模拟数据与真实用户数据。
5. **停止条件**：来源授权不明确、候选需要付费/登录或素材出现明显伪影时换来源；不能把自动测试通过作为用户美术定稿，不能通过放大低清图满足原生尺寸断言。

真实设置页复核发现，主题卡的横向窄幅裁切会截掉 Ocean 人物的头部。此切片同时在 `SceneArtwork.tsx` 的资源定义中提供缩略图取景范围，卡片取上部人物与天空，全窗仍用完整母图；保留 Journey 原有卡片取景，不改变用户全窗焦点。完成后重建实际消费的 UI 包并复核设置页截图。

### Night 旧备选：月下观星（历史，已由山谷眺望替代）

若继续采用现有星空题材，可细化为“月下观星”：远山、月光、极少量星点和低亮度极光，UI 使用深靛蓝、冷银灰与月光蓝。它与现有 Night 的迁移较直接，但应通过天空层次、冷色材质和主操作色，建立与 Ling Dark、远行问剑各自明确的辨识度。

优先推荐“雨夜书窗”，理由是六套主题中目前已有基础深色与远行问剑的宏大外景，温暖室内场景能补充另一种夜间体验。最终取舍由用户的氛围偏好决定。

## 必须同步细化的 UI

每套以同一组界面完成设计，沿用既有布局与交互：

1. **首页与 Shell**：背景构图、侧栏/顶栏/rail 材质、原 Logo 可读性、首页标题与快捷入口。
2. **输入框与主操作**：输入面板、工具栏、发送按钮、选中/hover/focus/disabled 状态。
3. **三类会话**：普通会话、频道、队友私聊的正文实底、用户消息、代码、引用、表格与提示；布局层透明，工作页背景继续自动减弱。
4. **管理页面**：插件行、自动化、模型工作台、队友列表的内容层级与空白区域。
5. **设置和弹层**：设置实底、主题卡、Menu/Popover/Dialog/Toast、错误与成功状态、键盘焦点。

自然绿、珊瑚与琥珀主色不能替代业务状态的语义。尤其 Breeze 中的成功态、Night 中的警告态，需要同时通过图标、文案、边框和语义色区分。正文目标对比度至少 4.5:1，有意义的图标和焦点至少 3:1；拟定颜色经检查后才能定为正式 token。

## 共用边界

- 保留原项目 Logo；场景不要求放入新的品牌 IP。若加入人物、动物或小船，须融入整张背景的光影与尺度。
- 首轮先把静态画面与 UI 材质定稿。后续若增加动态版本，复用已完成的共享播放、减少动态效果、暂停和静态回退策略。
- 内容布局、字体系统、控件尺寸与操作方式沿用当前产品；主题差异主要由背景、语义色、材质、边界和阴影表达。
- 原有全局自定义媒体及每主题 opacity/focus/paused 数据继续生效。设计稿的官方背景展示在隔离预览中进行，避免用户现有花卉 MP4 遮住候选画面，也不清除当前用户媒体。
- 远行问剑、Ling Dark、Ling Light 作为回归基线；本提案尚未改变它们的已验收实现。

## 实施切片与代码归属

| 阶段 | 交付与边界 |
|---|---|
| contract gate 方向选择 | 已改为森灵晴空、夏日海风、山谷眺望；分别为森林插画、夏日漫画、完整机甲游戏图，均使用现成图片 |
| D1 视觉稿 | 每套以相同视口展示首页、普通会话、设置/弹层；对比背景细节、阅读层级与主题辨识度 |
| D2 Breeze 试点 | 先用一套浅色主题校准暖白内容层、背景亮部和控件状态，再复用成熟规则到其余主题 |
| D3 Ocean / Night | 分别完成场景与材质，逐套复核而非仅替换背景；必要时更新共享 presentation 变量 |
| D4 回归验收 | 比较六套主题，验证三类会话、管理页、空状态、长内容、设置保护、窄窗与可访问性回退 |

正式实施主要归属 `packages/ui-react/src/theme/built-ins/ling-{breeze,ocean,night}.ts`、`packages/ui-react/src/styles/themes/built-in-themes.css`、共享 presentation profile、Web `styles/base.css` 的基础语义 token、`SceneArtwork.tsx` 与 `apps/web/public/themes/`。Feature 只消费共享变量，不增加按 theme ID 分叉的业务 UI。已有背景仓库、profile 模型和保存事务不因美术细化而改变 schema。

主题名称或说明若调整，使用现有 localization 流程。每套的验收记录分开维护，标明使用的母图/导出资源、源码摘要与真实浏览器证据；当前共享测试结果不能替代尚未执行的独立主题视觉验收。Desktop 发布门槛继续按既有背景验收矩阵执行，移动端不在本轮范围。

## 本轮交付与验证

此前完成三张公开实拍照片及 UI 配色。本轮已把 Ocean 换成完整夏日漫画插画，替换参考角色，并同步浅青侧栏、暖白输入框、珊瑚主操作/选中/焦点和浮层；卡片单独取上部构图，避免截掉人物头部。D1/D3 的 Ocean 本机实现和浏览器验证完成；Night 已按用户选定的山谷机甲图同步更新暖石墨内容层、铜金控件、边框、滚动条与设置卡取景。Night 本机视觉验收见专项验证文档，D4 Desktop 发布门槛仍开放。原 Logo、Journey、Ling Dark 和 Ling Light 保留。

| 主题 | 当前背景资源 | 导出尺寸 | 背景体积 | UI 主色 |
|---|---|---|---|---|
| Breeze 森灵晴空 | `forest-clearing-v1.webp`（2026-10-29 自研生成，取代来源不明旧图） | 1672×941 | 317870 bytes | 浅天空蓝、鼠尾草绿、奶白、叶绿 |
| Ocean 夏日海风 | `summer-manga-v1.webp`（现成插画，来源站标注 CC0/AI 创作） | 1344×756 | 254744 bytes | 海盐白、浅青、珊瑚 |
| Night 山谷眺望 | `valley-overlook-v1.webp`（用户选定游戏美术，公开分发许可未确认） | 3840×2160（下载像素） | 724910 bytes | 暖石墨、夕照铜金 |

当前资源页面、权利状态、实际尺寸、源文件/导出 SHA-256 与生成提示词见 [v7 场景来源清单](../../../apps/web/public/themes/scene-themes-v7.sources.json)（Ocean/Night 仍在 v6 清单）。Ocean 为原生 1344 宽，未放大；Night 新图保留下载的 3840×2160，不放大，不将 CDN 像素声称为原生 4K。旧雨窗照片原生 1000 宽母图曾放大到 1672 宽，不能据此声称高清原图。旧 [v2 照片清单](../../../apps/web/public/themes/photographic-scenes-v2.sources.json)、[v1 兼容别名](../../../apps/web/public/themes/photographic-scenes-v1.provenance.json)及生成提示词仅作历史记录。

D4 状态和当前源码绑定的执行结果见[专项验证记录](../clients/plans/photographic-scene-themes-validation.md)。Night 背景已获用户确认，整体 UI 视觉仍供用户审阅；浏览器检查不关闭签名安装包、跨平台、长时间性能等既有发布门槛。



### 实测补充：主题语义 token 收敛

2026-10-28 已完成旧样式变量收敛：Web 与会话组件直接消费 `--ling-*` 语义 token，删除 `base.css` 中的旧别名映射、空的 `ling.legacy` layer 和独立的全局兼容样式入口。主题切换只改变主题 manifest 提供的 token 值，页面组件不再依赖旧变量或深色专用兜底选择器。浏览器检查直接读取活动主题的语义 token，并覆盖频道、队友私聊、普通会话及工作台表面。
