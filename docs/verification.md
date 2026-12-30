# 插件开发和验证

安装用户直接使用 [Releases](https://github.com/H2318213131/orca-codex-desktop/releases/latest) 中的 ZIP。以下步骤仅供维护者使用。

## 独立构建

在仓库根目录使用 Node.js 24 和 npm。重建运行时无需下载或构建整套 Orca。提交时一起提交锁文件、运行时及许可证。

```powershell
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
npm run verify
```

在 Windows 上另外检查商店应用识别、系统激活接口和启动条件。测试使用合成清单和模拟进程，不启动真实应用。

```powershell
pwsh -NoProfile -File tests/paths.ps1
powershell.exe -NoProfile -NonInteractive -File tests/startup.ps1
```

## 通过 Orca 检查

使用本机的 Orca CLI。先生成类型，再检查原生面板的场景和交互。

```powershell
orca plugin validate plugin --json
orca plugin types plugin --json
orca plugin check plugin --json
orca plugin test plugin --json
node node_modules/typescript/bin/tsc -p plugin --noEmit
```

检查面板首次打开只加载目录，普通模式给出明确提示，点「启动并连接」可以恢复，已发出的消息不会因重连而重复提交。用合成数据核对等待状态、最近和置顶、上下文、Markdown、侧聊，以及独立的 Skydive 授权。截图和完整面板检查报告只使用 [模拟场景](../plugin/src/panel.check.ts)。真实目录检查只记录数量和结果，不保留项目名、标题和会话编号。

## 监听与回执回归

用模拟的 Desktop 和临时数据库检查订阅先于首屏、身份切换、慢请求、非前台面板、无活动监听、重连不重发与同文重输。测试只替换外部 I/O。面板事件测试让长驻请求在隐藏或撤权后结束，再等待宿主空闲。读端回归可单独运行。

```powershell
node --test --test-concurrency=1 tests/reader.test.mjs tests/desktop-watch.test.mjs tests/desktop-channel.test.mjs tests/panel-session.test.mjs tests/send.test.mjs
```

## 打包和验收

使用合成会话核对设置默认关闭、原有发送权限不扩大、确认前取消、切换目标、停用再启用和过期版本。仅在获得授权的专用空会话上实测权限，完成后读回原始配置。MCP 不显示工具参数、认证细节和错误原文。每次只发送一次设置变更，回执延迟时只重读状态。

维护者使用 Python 3 标准库生成可重复的 ZIP，插件运行时不使用 Python。

```powershell
npm run pack:plugin
npm run verify
```

1. 对照 `release/SHA256SUMS` 核实压缩包。重复打包，两次 SHA-256 必须相同。不要把开发目录、日志、账号、配对信息或会话打进 ZIP。
2. 解压到新目录，从 Orca 插件页选择「添加插件 → 从文件夹」。检查路径、版本、可信 Worker、通知和插件设置权限、状态栏、命令、面板，再在隔离窗口中批准。
3. 确认启用后 Worker 在打开面板前已经启动。关闭再打开隔离窗口，核对状态。停用后检查旧面板不能继续向 Worker 请求数据。模拟未启动、普通模式、其他进程占用端口、启动竞态和超时。真实关闭或重启他人的应用需要另行确认。
4. 发布前检查 README 的版本和下载地址。将 ZIP 和 SHA256SUMS 上传为同一 GitHub Release 的资产。下载后重新核对散列。源码分支不存安装包。
