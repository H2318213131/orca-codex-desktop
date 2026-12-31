<h1 align="center">Codex Desktop for Orca</h1>

<p align="center"><a href="README.en.md">English</a> / <strong>简体中文</strong></p>

<p align="center"><strong>Orca 与 Codex Desktop 共享会话。</strong>在一端开始对话，换到另一端接着聊。</p>
<p align="center">
  <strong><a href="https://github.com/H2318213131/orca-codex-desktop/releases/download/v0.6.0/codex-desktop-bridge-0.6.0.zip">下载 Windows 插件 0.6.0</a></strong>
  · <a href="https://github.com/H2318213131/orca-codex-desktop/releases/latest">最新 Release</a>
  · <a href="plugin/README.md">安装与排查</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.png">
    <img width="46%" align="top" alt="会话列表中的置顶、运行、等待回答和侧聊" src="docs/images/catalog-light.png">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.png">
    <img width="46%" align="top" alt="选中会话后查看 Markdown 回复、上下文和关联侧聊" src="docs/images/chat-light.png">
  </picture>
</p>
<p align="center"><sub>Orca 原生组件渲染的会话列表与详情，使用虚构的「微光笔记」项目。</sub></p>

## 安装并使用

已有 Windows 商店版 Codex Desktop 和 Orca 桌面版 1.4.295 或更新版本即可。无需另装 Python、Node.js 或 Codex CLI。

1. 打开 [Releases](https://github.com/H2318213131/orca-codex-desktop/releases/latest)，下载 Assets 里的 **codex-desktop-bridge-0.6.0.zip** 并解压。GitHub 的 Source code 是开发源码。
2. 在 Orca 选择 **插件 → 添加插件 → 从文件夹**，选择直接包含 `orca-plugin.json` 的文件夹，核对来源和权限后启用。
3. 打开 **Codex Desktop** 面板。会话目录自动加载，点进会话后才读取最近的文字。要回复或新建聊天，在插件设置里打开「允许在独立面板发送消息」。

## 连接会自动检查

| 打开 Orca 时 | 插件会怎样做 |
| --- | --- |
| Codex 未运行 | 自动启动官方应用的本机调试模式。 |
| 已能安全连接 | 复用现有进程，收起状态栏提示。 |
| Codex 正在普通模式运行 | 在状态栏和桌面提醒。保存工作，从托盘退出 Codex，再点「启动并连接」。 |
| Codex 已启动但读不到会话 | 提示检查目录或版本兼容性。等主页加载完，点「重新检查」。 |
| 应用缺失、端口冲突或无法核验身份 | 停止连接并提示原因，保留已有窗口。 |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/connection-dark.png">
    <img width="428" alt="已在普通模式运行时的提醒，以及启动并连接和重新检查按钮" src="docs/images/connection-light.png">
  </picture>
</p>

插件不会替你退出 Codex 或接管账号登录。可在设置里关闭「随 Orca 启动 Codex Desktop」。关闭后仍能手动连接。[连接和权限说明](plugin/README.md#权限)

## 面板里能做什么

- **找会话**　按项目、置顶、最近、未读、进行中和待处理筛选，打开关联的 `/btw` 侧聊。未读状态来自官方应用。等待回答或审批时，请回到官方应用处理。
- **读回复**　出现「实时更新」时，当前会话会跟随官方回复。需要时点「更早的消息」，看完点「返回最新」。旧版缺少监听或身份核验能力时，面板会提示手动刷新。
- **看状态**　查看当前会话编号、上下文、账号额度窗口和 MCP 工具数量。
- **改设置**　在插件设置中开启「允许手动更改会话设置」，进入会话后选择权限、模型、推理强度等。支持任务运行中切换权限。置顶、重命名和权限切换均需确认。
- **继续对话**　向空闲会话发文字，在所选项目中新建会话，或直接发起无项目聊天。发送结果不确定时会保留草稿，请先在官方应用核对，插件不会自动重发。

## 可选的 Skydive

在电脑上主动连接专用助手后，可输入任务、确认麦克风状态、停止任务，在官方额度暂停时继续。此功能独立授权，默认关闭。只用聊天无需 UAC。[使用条件与限制](plugin/README.md#可选的-skydive)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/skydive-dark.png">
    <img width="400" alt="Skydive 浮窗已就绪，任务仍是未发送草稿" src="docs/images/skydive-light.png">
  </picture>
</p>
<p align="center"><sub>模拟的助手就绪状态。图中任务未发送。</sub></p>

## 信任与兼容性

本插件由社区维护，依赖官方应用的本机调试和版本相关接口。请只在可信电脑上安装。可信 Worker 以当前用户权限运行，申请管理自身设置和发送通知的权限。调试端口固定为 `127.0.0.1:19643`，其他本机进程可能访问，请勿对外转发。

[插件实现与边界](docs/architecture.md) · [开发与验证](docs/verification.md) · [许可证](LICENSE) · [依赖声明](plugin/runtime/NOTICE.txt)
