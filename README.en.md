<h1 align="center">Codex Desktop for Orca</h1>

<p align="center"><strong>English</strong> / <a href="README.md">简体中文</a></p>

<p align="center"><strong>Start a chat in Codex Desktop and continue it in Orca.</strong> Follow replies right in the sidebar.</p>
<p align="center">
  <strong><a href="https://github.com/H2318213131/orca-codex-desktop/releases/download/v0.6.0/codex-desktop-bridge-0.6.0.zip">Download for Windows (0.6.0)</a></strong>
  · <a href="https://github.com/H2318213131/orca-codex-desktop/releases/latest">Latest release</a>
  · <a href="#connection-help">Connection help</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.png">
    <img width="46%" align="top" alt="Conversation list with pinned chats, active tasks, pending questions and side chats" src="docs/images/catalog-light.png">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.png">
    <img width="46%" align="top" alt="Open conversation with a Markdown reply, remaining context and a linked side chat" src="docs/images/chat-light.png">
  </picture>
</p>
<p align="center"><sub>A sample project in Orca. The plugin interface is in Simplified Chinese.</sub></p>

## Install on Windows

This independently maintained plugin works with **[Orca](https://orca.dev/) desktop 1.4.295 or later** and **Codex Desktop from the Microsoft Store** on the same PC. Sign in through Codex Desktop first. No Python, Node.js or Codex CLI setup is needed.

1. Download **codex-desktop-bridge-0.6.0.zip** under **Assets** on the [release page](https://github.com/H2318213131/orca-codex-desktop/releases/latest). Right-click the ZIP and choose **Extract All**.
2. In Orca, open **Settings → Plugins** (设置 → 插件). Turn on plugins if prompted, then choose **Add plugin → From a folder…** (添加插件 → 从文件夹…). Select the extracted **codex-desktop-bridge** folder that directly contains `orca-plugin.json`.
3. Review the [permissions](#permissions-and-compatibility) and enable the plugin. Open **Codex Desktop** in the sidebar. The list loads automatically. Select a chat to load its recent messages.

The panel is **只读** (read-only) by default. [Enable sending and session changes](#send-messages-and-change-settings) separately.

## Connection help

By default, the plugin checks the connection when you enable it and when Orca starts. It reuses the running Codex app if it can verify the connection. If Codex is closed, it starts the app in local debugging mode. The status bar notice disappears once connected.

| Orca status | What to do |
| --- | --- |
| 需退出普通模式 (Normal mode) | Save your work and let tasks finish. Quit Codex from the Windows system tray, then click **启动并连接** (Start and connect). |
| 目录未就绪 / 会话目录不可用 (Conversation list unavailable) | Wait for the Codex home screen, then click **重新检查** (Check again). If you set `CODEX_HOME`, enter that folder in **Codex 数据目录（可选）** (Codex data folder). |
| 未找到应用 (App missing) | Check that your Windows account has the Store version installed. |
| 端口占用 / 未能核验 (Port busy or app unverified) | The plugin stays disconnected and leaves windows open. Check for a port conflict or an incompatible Codex version. |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/connection-dark.png">
    <img width="428" alt="Orca prompts you to quit Codex from the system tray before reconnecting" src="docs/images/connection-light.png">
  </picture>
</p>

For manual startup, turn off **随 Orca 启动 Codex Desktop** (Start Codex Desktop with Orca) in plugin settings.

## Read and follow conversations

- **Find a chat.** Search by project or title, filter for recent, pinned, unread, active or pending chats, and open linked `/btw` side chats. Browsing preserves **未读** (Unread) flags.
- **Follow replies.** Look for **实时更新** (Live updates). In **手动刷新** (Manual refresh) mode, click **刷新** (Refresh). Browse history with **更早的消息** (Earlier messages) and **返回最新** (Back to latest).
- **Check usage.** The chat shows remaining context. Open **状态与额度** (Status and usage) for the conversation ID and usage limits, or **MCP** for server names and tool counts.

Return to Codex Desktop to answer pending questions, review approval requests, open attachments or read any history omitted from the panel.

## Send messages and change settings

In Orca’s plugin settings, enable the actions you need.

- **允许在独立面板发送消息** (Allow sending). Click **刷新目录** (Refresh list). Reply to an idle chat with **发送** (Send). For a new conversation, select a project and click **项目内新建** (New in project), or use **新聊天** (New chat) without a project.
- **允许手动更改会话设置** (Allow session changes). Open **会话设置** (Session settings) to pin or rename a chat, change models, adjust reasoning effort or switch permissions. Confirm each change carefully. **完全访问** (Full access) lets Codex run commands, edit files and access the network without asking each time. During a task, some permission changes take effect on the next turn.

If you see **发送结果待核对** (Delivery unconfirmed), check Codex Desktop before clicking **我已在官方应用核对** (I checked in Codex Desktop). The plugin keeps your draft in the open panel and never resends it automatically. Save important drafts before closing the panel or upgrading.

## Optional Skydive controls

Skydive is off by default. It can share your screen, control apps and use your quota. It requires a compatible Codex Desktop build and a verified worker from a signed Orca installation.

Enable **允许连接本机 Skydive 助手** (Allow the local Skydive helper), choose **Skydive → 连接助手** (Connect helper) and review the Windows UAC prompt. Regular chat needs no administrator access.

Check the floating window and microphone before sending. **继续（使用额度）** (Continue using quota) resumes a task paused for a usage warning. Use **停止任务** (Stop task) to end it. **关闭助手** (Close helper) can leave tasks running.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/skydive-dark.png">
    <img width="400" alt="Skydive helper ready with the microphone muted and a task in the draft field" src="docs/images/skydive-light.png">
  </picture>
</p>
<p align="center"><sub>Simulated helper status with an unsent draft.</sub></p>

## Permissions and compatibility

Use this plugin only on a trusted PC. Its trusted worker runs with your Windows account’s file and network access. It requests `settings:own` for plugin settings and `notifications:show` for connection alerts.

Other local processes may reach the debugging port at `127.0.0.1:19643`. **Never forward this port.** To stop debugging, turn off automatic startup, quit Codex from the system tray and reopen it from the Start menu. Codex updates can change the interfaces the plugin uses.

[Setup and troubleshooting (Chinese)](plugin/README.md) · [Architecture (Chinese)](docs/architecture.md) · [Development and testing (Chinese)](docs/verification.md) · [MIT license](LICENSE) · [Third-party notices](plugin/runtime/NOTICE.txt)
