# 两种使用方式的边界

## 独立插件

`plugin/orca-plugin.json` 声明清单 v2、插件 API 1、可信 Node Worker 和一个组件面板。目录安装时 Orca 解析为 `local.codex-desktop-bridge`。面板的列表、输入、按钮、状态和时间由宿主组件绘制。开发目录和已审核文件应保持在可信位置。

[`plugin/worker/main.mjs`](../plugin/worker/main.mjs) 分开处理连接诊断、目录和会话读取、发送、新建及 Skydive 操作。诊断检查固定的本机端口和已有连接，不读取会话正文、不启动 Codex。Worker 按最近一次成功查询的目录核对会话和项目，项目版本由 Worker 取回，不接受面板指定的任意路径。发送前在挂起任务和实际调用两个位置复核开关与数据目录，切换配置使已发起的许可失效，运行中的主会话不能从此面板隐式引导。结果不明不会自动重发。

面板沿用 Orca 的组件、设置订阅和面板生命周期。关闭面板时取消等待中的请求。最近筛选、侧聊父子关系校验、活动状态和使用量来自已有适配模块。官方缺失的用量保留为空。程序位置由当前用户的已签名应用包和清单提供，数据目录另行设置。

`provider/desktop.ts` 从增强版准备好的源码中引用同一套 Desktop 连接、本机校验、目录、请求回执和消息发送逻辑。构建成 `plugin/runtime/provider.cjs` 后，普通插件用户不需要再装依赖。面板只读当前账号可见的主会话，选中时按父会话查询可验证的侧聊，只展示最近若干条文字。长记录、原图、附件、引导、压缩、手机和协作要使用增强模式。

## 增强模式

上游 Orca 1.4.295 将 `agentHarnesses` 与 `sidebarCards` 列为预留贡献点。已有的 `agent.launch` 和 `agent.resume` 走终端启动流程，不能作为官方 Desktop 的替代连接。插件无法通过公开面板 API 注册原生手机 RPC。增强版本需要编译宿主补丁，不能靠在原版中装一份面板获得全部功能。

| 层 | 可复查的源码 | 作用 |
| --- | --- | --- |
| 已提交功能基线 | [adapter](../adapter)、[上游差异](../host/orca.patch) | 新文件与修改文件分开，保留上游原生组件和原有集成 |
| 官方连接 | [核验](../adapter/src/main/ai-vault/local-codex-verified.ts)、[接口](../adapter/src/main/ai-vault/local-codex-connection.ts) | 本机 Desktop 身份及归属检查，受限方法集合，账号、目录和侧聊关系复核 |
| 插件生命周期 | [启用条件](../native/src/main/ai-vault/codex-plugin.ts)、[激活差异](../host/activation.patch) | 检查版本、原生审批状态和 Worker 类型。正式安装核对已审核内容散列，开发模式核对固定目录。停用后切断连接、撤销协作、清空活动入口 |
| 会话与权限 | [共享类型](../adapter/src/shared/ai-vault/contracts/local-codex-history.ts)、[桌面 IPC](../adapter/src/main/ipc/ai-vault/local-codex-ipc.ts) | 保留原生选择、流式消息、工作树、活动列表、审批、通知和手动协作 |
| 手机 | [手机会话](../adapter/mobile/src/agent-history/MobileLocalCodexChat.tsx)、[工作区模式](../adapter/src/shared/ai-vault/local-codex-placement.ts) | 使用配对电脑提供的页面，保留直接配对限制、目录边界和手机原生入口 |
| 启动与隔离 | [启动脚本](../launcher/scripts/Open-Orca.ps1) | 使用独立运行目录；不会把开发机器的配置、配对凭据或会话打包 |

完整模式保留原有的项目和无项目聊天、工作树及工作区展示、置顶和侧聊、引导与排队、分支和回退、模型与额度、手动和空闲压缩、上下文提醒、提问和审批、文件和图片、智能体状态、通知以及受控会话协作。具体按钮仍取决于已连接 Desktop 的能力、配对权限和当前会话状态。独立面板不会复刻整个原生聊天 UI。

## Skydive 的控制范围

[组件面板](../plugin/src/Skydive.tsx) 与[设置](../plugin/orca-plugin.json)由 Orca 托管。[Worker](../plugin/worker/skydive.mjs) 校验操作和载荷。读取目录、普通发送、Skydive 的许可彼此独立。设置允许连接后，仍需由用户在电脑主动连接。

- **独立插件**核验签名安装版 Orca 的父子进程及 Windows 会话，在本机临时目录编译专用助手并请求 UAC。助手绑定这一轮插件 Worker 的进程和启动时间。
- **增强宿主**由电脑端原生入口管理助手。手机可操作本机已建立的连接，不能触发连接或关闭助手。处理命令前检查授权与来源，停用插件或关闭许可时撤销连接。
- **共用部分**包括[受限操作与回执](../native/src/main/ai-vault/skydive-channel.ts)、[进程绑定](../launcher/scripts/native-codex/SkydiveSession.cs)和[官方浮窗识别](../launcher/scripts/native-codex/SkydiveWindow.cs)。任务文字经本地命名管道传递。助手依靠 Windows UI Automation 核对窗口、输入控件和麦克风状态，控件不明时不发送。只有官方明确出现可继续的额度提示才允许继续。集成未提供通用桌面输入接口。

## 0.3.0 兼容性核对

| 位置 | 本版行为 |
| --- | --- |
| 安装包与主窗口 | 当多个 Windows 入口共用同一程序时，按唯一的 `codex` 协议注册识别主入口。再区分主窗口、独立窗口与桌宠悬浮窗。主窗口不唯一时拒绝连接。 |
| 项目与聊天 | 对齐 26.1215 的项目读取、新聊天和侧聊按需加载。项目校验不通过时保留输入，不把请求转发到其他项目。 |
| 手动改名 | 增强宿主提供手动改名来源，保留原标题校验和结果回读。 |
| 配对手机 | 增强模式复用 Orca 草稿存储。文件链接在预览失败时仍可尝试原生下载。 |
| 范围 | 此版本只同步 Codex 和 Skydive 集成。保留原版 Orca 的配对和网络行为，排除自定义换网、团队轻聊、用户配置和实际会话。 |

## 更新

[版本清单](../host/version.json) 记录上游、已提交功能基线、加入插件启用逻辑后的三个源码树散列。准备脚本在每一阶段核对 Git 对象。更新时先确认上游版本、重放补丁并解决真实冲突，再重新生成适配层与插件宿主树及 Worker。不可用的接口保持失败状态。不要把其他版本的审批指纹、机器配置或运行数据写进源码。
