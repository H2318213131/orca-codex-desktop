# 插件实现与边界

插件安装包内只有一个组件面板、一个可信 Worker、本机连接脚本和可选的 Skydive 助手源码。安装时 Orca 直接加载面板源码和已打包的运行时。日常使用不需要开发工具链。

## 启动过程

1. [插件清单](../plugin/orca-plugin.json) 声明状态栏项目。Orca 在批准并启用插件后启动常驻 Worker，停用时结束它。只有桌面宿主具有状态栏接口。
2. [连接控制器](../plugin/worker/connection.mjs) 先核对桌面宿主和设置。连接可用就直接复用。启动检查、首次打开面板和状态栏重试共用同一项在途请求。关闭自动启动或停用插件会撤销在途的启动请求。
3. [启动脚本](../plugin/scripts/native-codex/startup.ps1) 检查当前用户的 Windows 商店包和主进程。若多个入口使用同一程序，只接受唯一注册 `codex` 协议的入口。普通进程、端口冲突或身份不明确时保留现场。
4. 只有确认应用没有运行时才使用 Windows 的 [ActivateApplication](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-iapplicationactivationmanager-activateapplication) 启动注册的官方应用。使用固定的本机地址和端口。启动前重新核对状态，用同一 Windows 会话中的互斥锁防止并发启动。确认后等待原进程就绪，超时不会再次启动。
5. [连接模块](../provider/bridge/connection.ts) 复核监听地址、进程归属和连接对端。只选择唯一的主窗口。独立窗口和桌宠不充当主窗口。检查项目目录时，若索引中有可用的会话编号，还会用一个编号核对当前账号的列表接口，不打开会话或请求正文。
6. 连接异常会在 Orca 状态栏显示。启动时的告警还会尝试通过 Orca 原生通知送达，遵守当前通知设置。状态栏和面板操作可主动重试。

## 会话及权限

| 模块 | 用途与限制 |
| --- | --- |
| [目录](../provider/bridge/catalog.ts) · [只读快照](../provider/bridge/snapshot.ts) | 读取本机目录索引和特定布局键，合并已提交的 SQLite WAL。只在进程内存里查询快照。 |
| [会话](../provider/bridge/threads.ts) · [侧聊](../provider/bridge/sides.ts) | 仅列出当前账号在官方应用可见的会话。对照工作目录和父子关系。不会按标题相似度猜测会话。 |
| [桌面调用](../provider/bridge/page.ts) | 按已核验的版本选择会话服务、项目和创建入口，识别失败时停止，写入结果不明时不换入口重发。 |
| [会话设置](../provider/bridge/session.ts) · [权限](../provider/bridge/permissions.ts) | 在官方窗口中按项目策略和模型计算候选项。权限确认与当前会话、回合、策略和权限快照绑定。运行中向官方入口传入当前回合编号，输出进度变化不会使菜单失效，换回合后旧确认失效。设置变化、停用或切换目标会使旧确认失效。返回慢时只重试读取。 |
| [MCP 状态](../provider/bridge/mcp.ts) · [额度](../provider/bridge/quota.ts) | 用户打开时才读取。MCP 列表仅传递名称、工具数量和失败标记。额度只显示官方报告的值，没有兑换、登录或账单操作。 |
| [文字发送](../provider/bridge/send.ts) | 发出前复核开关、项目版本、会话状态及工作目录。保存本机请求回执，结果不明时不重发，不把指令当普通输入发送。 |
| [Skydive](../plugin/worker/skydive.mjs) | 单独的设置和显式连接。打开插件、读取会话和普通发送都不触发 UAC。只允许专用助手连接通过身份核验的签名进程，拒绝不匹配的工作进程。 |

`settings:own` 用于读取本插件设置，`notifications:show` 用于启动异常提醒。可信 Worker 本身以当前用户权限运行。请勿公开本机调试端口。停用插件不会终止官方应用中正在执行的任务。

## 面板怎样接收会话变化

1. [目录和历史](../provider/bridge/reader.ts) 先按本机索引分批查当前账号可见的会话，只对需要核对状态的候选读取最新回合摘要。打开指定会话时，读端核对归属、目录和身份，先注册监听再读首屏，返回前重新核验。已有的侧聊还要验证父会话和关联仍在。
2. [页面订阅](../provider/bridge/page-watch.ts) 使用官方应用的本地通知接口。[连接池](../provider/bridge/connection.ts) 共用一个已核验的连接，每个读者有自己的游标。空闲确认游标不读聊天正文。发送给面板的增量只含当前回合的助手文本，先核对阅读身份、线程和目录。普通状态变化合并后按需读取，纯队列变化不重读正文。
3. [Worker](../plugin/worker/session.mjs) 按面板实例隔离目标和权限。原生游标、工作目录与账号核验值保留在 Worker 内。[定向推送](../plugin/worker/watch.mjs) 使用 `orca.panels.post`，面板用 [plugin.on](../plugin/src/follow.ts) 接收。Orca 会在面板关闭时取消在途请求，插件在 120 秒上限前续接同一监听，避免定时重开会话。隐藏、返回、切换目标与停用会释放监听。
4. 普通首屏取 40 项，查找未决回执或翻页时取 60 项。官方返回的页面太大时缩小读取范围，保留对应的原始游标。面板在[展示层](../plugin/src/timeline.ts)按组件限制分段。旧端缺少可用的阅读身份时只交付重新核验的单页，不拼接跨身份历史。
5. [输入框](../plugin/src/submission.ts)为每次主动发送保留同一个请求编号。成功回执可以先于发送调用到达。只认本次会话里同一请求的回执，新编辑的草稿即使内容相同也保留。新建会话依照官方创建回执与首回合接受结果确认，不按文字或目录相似性推断。

## 版本及来源

- 面板使用 Orca 清单 v2 和组件 API。原有接口按 [Orca 插件文档](https://orca.dev/docs/plugins/overview) 和 [v1.4.295](https://github.com/stablyai/orca/tree/v1.4.295) 接入，0.6.0 使用 [v1.4.327 的面板与 Worker 接口](https://github.com/stablyai/orca/blob/v1.4.327/docs/reference/plugin-declarative-ui.md) 复核。部分运行环境采用独立的运行时进程，Skydive 身份验证不通过时会保持不可用。
- 连接、索引、侧聊和发送来自本仓库 0.3.0 的适配实现，保留实际使用的接口，已独立于 Orca 整体构建。部分逻辑沿用上游 Orca 的并发读取和运行时处理，遵循 [MIT 许可](../LICENSE)。
- `plugin/runtime/provider.cjs` 由 [独立入口](../provider/desktop.ts) 生成。打包依赖和许可证见 [NOTICE](../plugin/runtime/NOTICE.txt)。
- 0.5.0 在 Windows 商店版 Codex Desktop 26.1218.6710.0 上核验了目录、新建会话、单会话权限切换和还原。保留 26.1215 的目录适配并以模拟数据回归。旧版缺少可核验的权限入口时仅禁用相关能力。

[安装和排查](../plugin/README.md) · [开发与验证](verification.md)
