# 构建增强模式

需要原生工作区和手机时，使用与 [0.3.0 插件](../release/codex-desktop-bridge-0.3.0.zip?raw=true) 配套的宿主。只在电脑上用独立面板可以直接[从文件夹安装](../plugin/README.md)。

建议使用较短的本地路径，准备 Git、PowerShell 7、Node.js 24、pnpm 12.18.0、Orca 对应的 Bun 版本以及 Windows 原生构建依赖。上游还需要 Visual Studio C++ 工具、Python 3 和 Rust。先执行以下命令还原仓库，再参照还原后的 `workspace/orca/.github/CONTRIBUTING.md` 检查环境。

```powershell
node tools/prepare.mjs
pwsh -File tools/build-host.ps1
```

- 还原脚本只在全新的 `workspace/orca` 中操作。也可改用 `node tools/prepare.mjs --local <现有Orca源码库>`，该库必须持有 [固定上游提交](../host/version.json)。脚本先校验上游树，再校验完整适配源码树和插件宿主树。已有目录会停止，避免覆盖更改。
- 默认构建桌面、CLI 和配对手机页面。需要 SSH 服务器时，在首次构建命令后加 `-OrcaResources '解压出的同版官方 resources 目录'`。该目录需包含版本及提交匹配的服务器模板和原生资源，脚本将调用 Orca 自带的模板校验和重建流程。省略此参数时跳过 SSH 服务器模板。仓库不含第三方发行包。
- 已在此检出目录完成依赖安装时，可以使用 `-ReuseInstall`。不要将其他安装的用户配置或 node_modules 整体复制到这个目录。
- 还原后应用使用独立的 `workspace/.runtime/desktop` 配置目录。不会导入原安装里的手机配对、SSH 主机、账号或会话正文。新配置需要自行配对手机。Orca 已有的 Claude、终端、SSH 等继续由宿主管理。

手动运行 `workspace/Open-Codex.cmd` 和 `workspace/Open-Orca.cmd`。按[从文件夹安装](../plugin/README.md)的步骤，在增强版窗口安装同一版原始 ZIP 解压出的文件夹。增强宿主会核对 Orca 记录的安装内容散列，不能混用旧版宿主和新版插件。不要把类型生成目录、日志或其他文件放进正式安装源。

## 开发模式

开发者也可在本仓库根目录运行以下命令，直接加载仓库中固定的 `plugin` 开发目录。这是单独的调试流程，与正式安装二选一。

```powershell
pwsh -File tools/host-plugin.ps1 review
pwsh -File tools/host-plugin.ps1 load
# 检查返回的路径、版本和权限，再使用当次 approvalFingerprint
pwsh -File tools/host-plugin.ps1 load -Approve '<本次返回的确认值>'
pwsh -File tools/host-plugin.ps1 list
```

## 管理与权限

原生面板由 Orca 管理。读取和写入都需要插件处于已批准、已启用状态。独立面板的只读开关只约束独立面板，**增强模式的原生会话具备发送、审批、文件读取和设备同步等能力**。必须信任本仓库的源码和宿主才能使用。打开自动登记、空闲压缩和协作前，请核对影响范围。

- 自动登记本地项目为显式选项。需要时运行 `pwsh -File tools/host-plugin.ps1 register-projects`，然后重开增强版。这会按目录登记已有及以后新增的合规本地项目，跳过盘符根目录、链接工作树和 SSH。保留已登记目录记录，避免反复加回手动移除的项目。
- 开发目录的停用或卸载可分别运行 `pwsh -File tools/host-plugin.ps1 disable` 和 `pwsh -File tools/host-plugin.ps1 unload`。重新启用使用 `enable`，按 Orca 提示复核。停用会拒绝新的桌面请求，不会终止已交给官方应用执行的工作。
- 先在需要协作的会话中显式启用本机协作。编排仍受会话、主机和工具调用身份检查。不会默认开放全部 Codex 历史给其他智能体。

## Skydive 和手机

插件设置中的「允许连接本机 Skydive 助手」初始关闭。构建脚本使用 Windows 自带的 .NET Framework 64 位编译器生成本地专用助手。启用设置后，到电脑侧栏的 Codex 区域打开 Skydive，点击「连接助手」并审核 UAC。增强模式下，独立面板会引导你使用这个入口，避免启动两个助手。

手机仅可操作由电脑建立的连接。可在电脑端关闭助手、撤销开关或停用插件。中断连接不会撤回已交给官方浮窗的任务。

[回到首页](../README.md) · [查看实现](architecture.md) · [复建验证](verification.md)
