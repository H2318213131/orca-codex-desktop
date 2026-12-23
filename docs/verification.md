# 验证与复建

从私有仓库的干净检出执行。测试不需要把本机数据提交到仓库。

## 独立插件

```powershell
node --test tests/worker.test.mjs tests/skydive.test.mjs
pwsh -File tests/paths.ps1
orca plugin validate .\plugin --json
orca plugin inspect .\plugin --json
orca plugin types .\plugin --json
orca plugin check .\plugin --json
orca plugin test .\plugin --json
node tools/verify.mjs
```

清单应只有一个组件面板、可信 Worker 和 `settings:own`。插件内测试还覆盖诊断不读会话、最近和置顶、等待状态和剩余上下文。独立 Node 测试验证 Worker 的拒绝条件和数据目录切换撤销旧目标。Windows 脚本以模拟清单验证非系统盘、中文路径、后台辅助程序、越界路径及身份不明时拒绝。

正式安装请使用全新解压的发布目录。运行 `plugin inspect`，将 contentHash 与增强宿主的 releaseContentHash 核对。不要对正式安装源运行 `plugin types`，它会增加隐藏的类型文件并改变安装内容。更新插件时需要用 Orca 的检查结果更新宿主中锁定的版本与内容标识，重新校验并构建。

## 增强模式

```powershell
node tools/prepare.mjs
pwsh -File tools/build-host.ps1
node tools/verify.mjs
node workspace/orca/node_modules/typescript/bin/tsc -p plugin --noEmit
bun check -p provider/tsconfig.check.json --threads 2 --no-pretty --all
```

最后一条使用宿主指定的 Bun，检查独立 Worker 编译前引用的 Desktop 接口。这个入口位于面板和宿主两套常规类型检查范围之外。单独的检查配置不会改变打包器的编译选项。

类型检查前需运行上面的 `plugin types`。可用同一份构建的 CLI 替代全局命令，例如 `node workspace/orca/out/cli/index.js plugin check plugin --json`。在具备对应依赖的 Windows 机器上，可在 `workspace/orca` 内执行下列定向检查。仓库内已有的测试沙盒会创建临时项目，不使用业务会话。

```powershell
$env:ORCA_BACKGROUND_LAUNCH='1'
$files = git ls-files -- 'src/main/ai-vault/local-codex-*.test.ts' 'src/shared/ai-vault/local-codex-*.test.ts' 'src/main/runtime/rpc/methods/history/local-codex-mobile.test.ts' 'src/renderer/src/components/activity/threads/local-codex-activity.test.ts'
$files += @('src/main/ai-vault/skydive-channel.test.ts', 'src/main/runtime/rpc/server/pairing/network/mobile-direct-routing.test.ts', 'src/main/runtime/rpc/server/pairing/delegated-phone-server-offers.test.ts')
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts $files --maxWorkers=2
Push-Location mobile
node ../node_modules/vitest/vitest.mjs run src/agent-history/use-mobile-codex-draft-scope.test.ts --maxWorkers=1
Pop-Location
```

隔离验收时，先核对未授权时不可读，然后在插件管理页面审核并加载。打开同一条专用测试会话，检查独立面板和原生界面是否一致。停用后检查桌面请求被拒绝，项目入口消失。重新启用后需要再次核查协作授权。不要用真实业务会话验证写入、回退或删除。

## 权限与回执

- 用单独的 Orca 测试配置安装 ZIP。核对插件 `local.codex-desktop-bridge` 的版本、指纹及实际来源，授权前不得读取目录。重新启动隔离窗口后检查状态，停用后重新检查入口和请求是否都已关闭。
- 面板测试使用模拟状态。检查默认不连接、用户主动连接、取消 UAC、已授权后撤销、未知回执保留草稿、官方暂停时才可继续，以及增强宿主只由原生侧栏管理连接。命名管道与真实 UI 是两个验证步骤。组件测试通过无法证明当前机器的真实浮窗控件可用。
- 日常验证只检查经授权的汇总数据。真实发送、账号额度确认和可控制电脑的 Skydive 操作需另行授权。不要使用业务会话生成演示图。

## 文档截图

[场景](../plugin/src/panel.check.ts)提供 `welcome`、`catalog`、`chat` 和 `skydive`。在空白隔离配置的隐藏窗口中运行 `orca plugin shot ./plugin --panel conversations --scenario catalog --theme dark --width 428 --out catalog.png`。分别检查深色与浅色。截图命令报告成功时仍要核对内容。若后台合成器返回上一帧，用同一隐藏渲染器重放场景，仅截图 `[data-plugin-shot-replay]` 对应的合成组件。不要发布完整窗口。

## 重新生成安装包

```powershell
node tools/bundle.mjs
python tools/package.py
node tools/verify.mjs
```

打包只从明确列出的文件取材。运行时、凭据、日志、构建缓存、开发目录和用户数据不属于发布内容。不要使用整个工作目录打包。
