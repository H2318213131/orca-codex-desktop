# Codex Desktop for Orca

Windows 本地集成，面向 Orca 1.4.295。先下载 [0.2.0 文件夹安装包](release/codex-desktop-bridge-0.2.0.zip)，阅读 [安装、调试和故障排查](plugin/README.md)。另有 [旧版 0.1.0](release/codex-desktop-bridge-0.1.0.zip) 和 [校验值](release/SHA256SUMS)。

| 用法 | 安装内容 | 可用功能 |
| --- | --- | --- |
| 独立插件 | 在原版 Orca 的插件页从文件夹安装 | 连接诊断、项目搜索、最近与置顶筛选、运行和等待状态、Markdown、上下文与 Token、侧聊、手动刷新、可选发送与两种新聊天 |
| 增强模式 | 从本仓库构建指定版本的 Orca 并加载同一个插件 | 原生聊天、项目和工作树、标签页、状态与通知、手机配对页面、文件、引导与排队、审批、上下文、编排等已提交功能 |

两种模式都连接本机正在运行的官方 Codex Desktop。无需在插件内登录。独立面板只在你按下读取按钮后加载目录，选中会话后才读取正文。默认只读，回复进度需手动刷新。只有增强模式把会话接入 Orca 原生工作区和手机。

## 从文件夹安装

1. 下载并解压 ZIP。打开 `codex-desktop-bridge` 文件夹，确认其中直接包含 `orca-plugin.json` 和 `Open-Codex.cmd`。复制这个文件夹的完整路径。
2. 在 Orca 的 **插件 → 添加插件 → 从文件夹…** 中粘贴路径，点「安装」，按提示审核并启用。原版 Orca 会复制插件内容，之后可在详情页管理、停用或移除。以前用过开发目录时，先从「插件设置 → 开发文件夹」移除同名开发项。
3. **手动打开 Codex 调试模式**。保存工作并从托盘退出普通启动的 Codex，再双击解压目录下的 `Open-Codex.cmd`，等待官方首页就绪。已按调试方式运行时不必重开。这个步骤需要 Python 3。每次完全退出后都要用启动器再开。插件不会替你启动或关闭应用。
4. 在插件详情打开面板，点「检查连接」，成功后点「读取会话目录」。启动器从当前用户的 Windows 商店应用清单定位程序，支持不同安装盘符和版本目录。使用自定义 `CODEX_HOME` 时，在独立插件设置中填写数据目录。不要填程序所在目录。
5. 默认只读。需要发送时主动开启「允许在独立面板发送消息」。现有会话仅允许向空闲目标提交普通文本。可以选项目新建会话，或新建无项目聊天。结果不明时先在官方 Desktop 中核实。

升级时使用新解压的完整文件夹。保留源目录中的启动器供以后手动运行。官方应用的调试接口只允许本机访问，务必阅读 [安全边界与诊断说明](plugin/README.md)。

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

手动运行 `workspace/Open-Codex.cmd` 和 `workspace/Open-Orca.cmd`。按上面的「从文件夹安装」步骤，在增强版窗口安装同一版原始 ZIP 解压出的文件夹。增强宿主会核对 Orca 记录的安装内容散列，不能混用旧版宿主和新版插件。不要把类型生成目录、日志或其他文件放进正式安装源。

开发者也可在本仓库根目录运行以下命令，直接加载仓库中固定的 `plugin` 开发目录。这是单独的调试流程，与正式安装二选一。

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
