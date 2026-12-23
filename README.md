<h1 align="center">Codex Desktop for Orca</h1>

<p align="center">
  在 Orca 侧栏找到正在跑的 Codex 任务，接着聊，或把一件事交给 Skydive。
</p>
<p align="center">
  <strong><a href="release/codex-desktop-bridge-0.3.0.zip?raw=true">下载 0.3.0</a></strong>
  · <a href="plugin/README.md">安装与排查</a>
  · <a href="docs/enhanced.md">工作区与手机</a>
  · <a href="release/SHA256SUMS">校验值</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.png">
    <img width="46%" align="top" alt="按项目筛选会话，查看置顶、进行中和等待回答" src="docs/images/catalog-light.png">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.png">
    <img width="46%" align="top" alt="阅读 Markdown 回复，查看剩余上下文、模型和关联侧聊" src="docs/images/chat-light.png">
  </picture>
</p>
<p align="center"><sub>从目录打开一条会话。两张图均由 Orca 原生组件渲染，使用虚构的「微光笔记」项目。</sub></p>

## 选哪种方式

两种方式都连接本机已登录的 Windows 商店版 Codex Desktop，使用同一个插件包。

- **独立插件**装在你现有的 Orca 里，多一个 Codex 侧栏面板，无需另开应用。
- **增强模式**需要单独构建并运行一套 Orca，也就是增强宿主。它把 Codex 接入工作树、原生聊天和配对手机，使用独立的 Orca 配置目录。首次使用需在这套 Orca 中安装配套插件并单独配对手机。

| 你想做的事 | 独立插件 | 增强模式 |
| --- | --- | --- |
| 找到置顶、最近、运行中和等你回答的会话 | 搜索和筛选 | 原生工作区、活动与智能体列表 |
| 阅读回复、查看侧聊与用量 | 最近文字，手动刷新 | 原生聊天、实时输出、图片和文件 |
| 继续聊天或新建会话 | 手动允许发送后可用 | 原生输入框，支持项目和无项目聊天 |
| 引导、排队、审批、分支和压缩 | 在官方窗口处理 | 在 Orca 会话里处理 |
| 操作 Skydive | Windows 插件面板 | 电脑侧栏及机主直接配对的手机 |
| 安装方式 | [解压后从文件夹安装](plugin/README.md) | [构建配套宿主再安装](docs/enhanced.md) |

## 第一次使用

1. **安装插件。** 下载并解压 [Windows 安装包](release/codex-desktop-bridge-0.3.0.zip?raw=true)。在 Orca 选择 **插件 → 添加插件 → 从文件夹**，选中直接包含 `orca-plugin.json` 的 `codex-desktop-bridge` 文件夹，核对来源和权限后启用。
2. **手动启动 Codex。** 在没有任务运行时从托盘退出普通启动的 Codex，双击解压目录里的 `Open-Codex.cmd`。启动器需要 Python 3。若已经能通过连接检查，可以跳过这一步。
3. **读取目录。** 打开 **Codex Desktop** 面板，点「检查连接」再点「读取会话目录」。选择会话后才读取正文。独立面板默认只读，需要发文字时在插件设置中开启「允许在独立面板发送消息」。

> 本版按 **Orca 1.4.295** 和 **Codex Desktop 26.1215.5372.0** 核对。升级增强模式时，请同步更新宿主和插件。若项目列表变空、无法新建或更新后连不上，先看[连接诊断](plugin/README.md#使用与排查)。

## Skydive

在插件设置中打开「允许连接本机 Skydive 助手」，再从电脑端连接助手。只有专用助手请求 Windows 管理员授权。确认浮窗和麦克风状态后，输入任务并发送。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/skydive-dark.png">
    <img width="428" align="top" alt="Skydive 已就绪且麦克风关闭，任务草稿等待确认发送" src="docs/images/skydive-light.png">
  </picture>
</p>
<p align="center"><sub>独立面板的模拟就绪状态，画面中的任务未发送。</sub></p>

Skydive 可以查看屏幕、操作电脑并消耗额度，请在能监督任务时使用。**停止任务**会结束执行。只有官方浮窗出现可识别的额度暂停时，面板才提供**继续**。关闭助手会断开控制，已发出的任务可能继续执行。[查看授权、静音与撤销方式](plugin/README.md#发送聊天或交给-skydive)

## 连接与权限

- 这是社区集成，使用官方桌面应用的本机调试连接和版本相关的内部接口。无需额外的 Codex CLI 或插件登录。官方更新可能改变可用能力。
- 连接仅指向 `127.0.0.1:19643`，使用前核对应用包、进程、当前用户和端口。调试端口可能被其他本机程序访问，请勿对外转发。停用插件不会关闭官方应用或调试端口。
- 清单声明一个组件面板、`settings:own` 及可信 Worker。Worker 以当前用户身份运行，有访问本机文件和网络的能力。请只安装已审核的版本。
- 独立面板的发送开关只影响该面板。增强宿主的原生会话支持发送、文件读取、配对与手动审批。协作按会话单独开启，Skydive 默认关闭。

## 开发与版本

[架构及适配范围](docs/architecture.md) · [增强宿主构建](docs/enhanced.md) · [验证与复建](docs/verification.md) · [许可证](LICENSE) · [依赖声明](plugin/runtime/NOTICE.txt)

旧版安装包保留在 [0.2.0](release/codex-desktop-bridge-0.2.0.zip?raw=true) 和 [0.1.0](release/codex-desktop-bridge-0.1.0.zip?raw=true)。请勿提交个人配置、配对凭据、运行目录或会话内容。
