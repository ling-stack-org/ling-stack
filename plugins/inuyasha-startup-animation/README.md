# 犬夜叉启动动画插件素材

此目录保存插件清单和播放配置。经典镜头方向见[设计文档](../../docs/design/integrations/inuyasha-startup-animation-plugin.md)；正式 MP4 尚未取得可再分发的来源。将可发布的 H.264 MP4 放到临时打包目录的 `assets/startup.mp4`，不要把个人频道上传的片段提交到主仓库。

本地打包时，复制 `package/` 到临时目录，放入 `assets/startup.mp4`，再运行仓库现有的 `scripts/plugins/package-plugin.mjs --root <临时目录> --output <输出目录> --platform darwin --arch arm64 --version 1.0.0 --minLingVersion 0.1.0`。Windows x64 使用同一素材另打一个 ZIP。正式包另传 `--sourceSha <发布仓库提交 SHA> --repository ling-stack-org/ling-plugin-inuyasha-startup-animation --releaseTag v1.0.0`。打包前用 `ffprobe` 核对 H.264、无音轨、时长不超过五秒及文件大小不超过 12 MiB。

正式发布还需 Release 资产、来源 SHA、签名和官方 catalog 快照；本地开发 fixture 不能作为正式资源。
