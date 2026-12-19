# 验证与复建

从私有仓库的干净检出执行。测试不需要把本机数据提交到仓库。

## 独立插件

```powershell
node --test tests/worker.test.mjs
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
```

类型检查前需运行上面的 `plugin types`。可用同一份构建的 CLI 替代全局命令，例如 `node workspace/orca/out/cli/index.js plugin check plugin --json`。在具备对应依赖的 Windows 机器上，可在 `workspace/orca` 内执行下列定向检查。仓库内已有的测试沙盒会创建临时项目，不使用业务会话。

```powershell
$env:ORCA_BACKGROUND_LAUNCH='1'
$files = git ls-files -- 'src/main/ai-vault/local-codex-*.test.ts' 'src/shared/ai-vault/local-codex-*.test.ts' 'src/main/runtime/rpc/methods/history/local-codex-mobile.test.ts' 'src/renderer/src/components/activity/threads/local-codex-activity.test.ts'
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts $files --maxWorkers=2
```

隔离验收时，先核对未授权时不可读，然后在插件管理页面审核并加载。打开同一条专用测试会话，检查独立面板和原生界面是否一致。停用后检查桌面请求被拒绝，项目入口消失。重新启用后需要再次核查协作授权。不要用真实业务会话验证写入、回退或删除。

## 重新生成安装包

```powershell
node tools/bundle.mjs
python tools/package.py
node tools/verify.mjs
```

打包只从明确列出的文件取材。运行时、凭据、日志、构建缓存、开发目录和用户数据不属于发布内容。不要使用整个工作目录打包。
