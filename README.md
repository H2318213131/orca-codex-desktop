# Codex Desktop for Orca

Windows 本地集成，面向 Orca 1.4.295。仓库里有两种用法，共用 Codex Desktop 连接和项目解析代码。完整功能需要随附的 Orca 宿主改动。

| 用法 | 安装内容 | 可用功能 |
| --- | --- | --- |
| 独立插件 | 解压 [0.1.0 插件包](release/codex-desktop-bridge-0.1.0.zip)，在原版 Orca 中加载 | 项目与会话目录、搜索、活动提示、最近的文本消息、已保存侧聊、手动刷新、可选的发消息和两种新聊天 |
| 增强模式 | 从本仓库构建指定版本的 Orca 并加载同一个插件 | 原生聊天、项目和工作树、标签页、状态与通知、手机配对页面、文件、引导与排队、审批、上下文、编排等已提交功能 |

两种模式都连接本机正在运行的官方 Codex Desktop。无需在插件内登录。独立面板只在你按下读取按钮后加载目录，选中会话后才读取正文。默认只读，回复进度需手动刷新。只有增强模式把会话接入 Orca 原生工作区和手机。

## 安装独立插件

1. 使用自己的 Windows 账号，在本机下载并解压插件包。GitHub 网页可从上表进入文件页下载原文件。[SHA256SUMS](release/SHA256SUMS) 给出压缩包校验值。克隆仓库后也可直接使用 `plugin` 文件夹。
2. 先检查下方的连接条件。需要连接时，从解压后的 `launcher` 目录运行 `Open-Codex.cmd`。该启动器和 `scripts/native-codex` 需要放在一起。加载插件时选择解压后的 `codex-desktop-bridge` 子目录。下方 CLI 示例使用的是 Git 检出后的 `plugin` 路径。
3. 在 Orca 的设置中进入插件管理，将含 `orca-plugin.json` 的文件夹作为开发插件加载。也可以在仓库根目录运行下列命令。只在看过权限后批准当前内容，使用 Orca 当次返回的确认值。

```powershell
orca plugin validate .\plugin --json
orca plugin inspect .\plugin --json
orca plugin dev load .\plugin --environment local --json
# 按需执行 Orca 输出的带 --approve 的命令
```

4. 打开 **Codex Desktop** 面板，点「读取会话目录」。搜索或按项目筛选。选择一个会话查看最近文本及侧聊。要发送普通文字，在插件设置中开启「允许在独立面板发送消息」，再刷新面板。只会向已核验且空闲的会话发送；状态不明时先在官方应用里查看结果，避免重复发出。
5. 选择具体项目时可在该项目内新建；选择「全部会话」或「无项目聊天」时直接新建普通聊天。第一次发送才会真实创建。独立面板不执行斜杠命令、自动审批或运行中引导，长回复仅展示节选，附件请在官方应用或增强模式查看。

## 构建增强模式

建议使用较短的本地路径，准备 Git、PowerShell 7、Node.js 24、pnpm 12.18.0、Orca 对应的 Bun 版本以及 Windows 原生构建依赖。上游还需要 Visual Studio C++ 工具、Python 3 和 Rust。先执行以下命令还原仓库，再参照还原后的 `workspace/orca/.github/CONTRIBUTING.md` 检查环境。

```powershell
node tools/prepare.mjs
pwsh -File tools/build-host.ps1
```

- 还原脚本只在全新的 `workspace/orca` 中操作。也可改用 `node tools/prepare.mjs --local <现有Orca源码库>`，该库必须持有 [固定上游提交](host/version.json)。脚本先校验上游树，再校验完整适配源码树和插件宿主树。已有目录会停止，避免覆盖更改。
- 默认构建桌面、CLI 和配对手机页面。需要 SSH 服务器时，在首次构建命令后加 `-OrcaResources '解压出的同版官方 resources 目录'`。该目录需包含版本及提交匹配的服务器模板和原生资源，脚本将调用 Orca 自带的模板校验和重建流程。未提供资源时不声称已构建服务器。仓库不含第三方发行包。
- 已在此检出目录完成依赖安装时，可以使用 `-ReuseInstall`。不要将其他安装的用户配置或 node_modules 整体复制到这个目录。
- 还原后应用使用独立的 `workspace/.runtime/desktop` 配置目录。不会导入原安装里的手机配对、SSH 主机、账号或会话正文。新配置需要自行配对手机。Orca 已有的 Claude、终端、SSH 等继续由宿主管理。

启动 `workspace/Open-Codex.cmd` 和 `workspace/Open-Orca.cmd`。在增强版窗口通过设置加载本仓库的 **plugin** 目录，或从仓库根目录执行以下命令。增强模式要求从固定相对目录加载开发插件，避免误认另一个同名插件。

```powershell
pwsh -File tools/host-plugin.ps1 review
pwsh -File tools/host-plugin.ps1 load
# 检查返回的路径、版本和权限，再使用当次 approvalFingerprint
pwsh -File tools/host-plugin.ps1 load -Approve '<本次返回的确认值>'
pwsh -File tools/host-plugin.ps1 list
```

原生面板由 Orca 管理。读取和写入都需要插件处于已批准、已启用状态。独立面板的只读开关只约束独立面板，**增强模式的原生会话具备发送、审批、文件读取和设备同步等能力**。必须信任本仓库的源码和宿主才能使用。打开自动登记、空闲压缩和协作前，请核对影响范围。

- 自动登记本地项目为显式选项。需要时运行 `pwsh -File tools/host-plugin.ps1 register-projects`，然后重开增强版。这会按目录登记已有及以后新增的合规本地项目，跳过盘符根目录、链接工作树和 SSH。保留已登记目录记录，避免反复加回手动移除的项目。
- 停用或卸载可分别运行 `pwsh -File tools/host-plugin.ps1 disable` 和 `pwsh -File tools/host-plugin.ps1 unload`。重新启用使用 `enable`，按 Orca 提示复核。停用会拒绝新的桌面请求，不会终止已交给官方应用执行的工作。
- 先在需要协作的会话中显式启用本机协作。编排仍受会话、主机和工具调用身份检查。不会默认开放全部 Codex 历史给其他智能体。

## 连接和信任边界

- 本实现依赖 Windows 商店版官方应用、本机调试接口和版本相关的内部数据结构，未获官方兼容性承诺。应用更新后部分操作可能失效。仅在可信电脑使用。启动器需要 Python 3；如果官方应用已打开但没有本地连接，请先自行保存工作再从托盘退出，并用随附启动器打开。
- 本机连接固定为 `127.0.0.1:19643`，连接前核验安装包、进程、当前用户和套接字归属。不要对外转发该端口。本机其他程序可能访问调试接口。插件不会索取账号密码或令牌，不会启动独立 Codex CLI。
- 插件清单为 `trusted-worker`，声明 `settings:own` 和一个组件面板。可信 Worker 有当前 Windows 用户权限，权限列表不构成文件或网络沙箱。开发目录后续改动可能直接执行，请只加载自己审核过的目录。插件只将已核验的数据交给面板，发送回执保存在本机配置中。
- 不要提交 `workspace/`、运行配置、日志、配对材料或个人会话。请勿直接将完整宿主检出推至上游。此仓库保留原版许可证及插件依赖声明。

[架构与版本边界](docs/architecture.md) · [验证步骤](docs/verification.md) · [许可证](LICENSE)
