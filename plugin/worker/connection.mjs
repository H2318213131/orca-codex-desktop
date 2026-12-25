import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const execute = promisify(execFile);
const launcher = fileURLToPath(new URL("../scripts/native-codex/open.ps1", import.meta.url));
const item = "connection";
const descriptions = {
  ready: ["已连接", "已连接官方 Codex Desktop。"],
  normal: ["需退出普通模式", "请先保存工作，从系统托盘退出 Codex，再点 Orca 状态栏的 Codex 连接。"],
  stopped: ["未启动", "点击连接后启动官方 Codex Desktop。"],
  portConflict: ["端口占用", "无法核实 19643 端口属于官方 Codex。请先检查端口占用。"],
  unverified: ["未能核验", "请检查官方桌面窗口和本机调试连接。不会关闭已有窗口。"],
  notInstalled: ["未找到应用", "请确认当前 Windows 用户已安装受支持的商店版 Codex Desktop。"],
  launchFailed: ["启动失败", "Windows 未能启动官方应用，请检查商店应用和脚本运行策略。"],
  timeout: ["等待超时", "请查看 Codex 窗口，等首页加载完成后再点状态栏检查。"],
  noIndex: ["目录未就绪", "请确认官方应用已加载会话，并核对插件中的 Codex 数据目录。"],
  incompatible: ["会话目录不可用", "已检测到 Codex。等主页加载完再试，仍失败时请检查插件与 Codex 的版本兼容性。"],
  badHome: ["数据目录无效", "请检查插件中的 Codex 数据目录，或留空使用默认目录。"],
  unsupported: ["不支持", "此插件需要 Windows 和官方商店版 Codex Desktop。"],
};

async function localWindows(launch, signal) {
  if (process.platform !== "win32" || !process.env.SystemRoot) return "unsupported";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "psmodulepath"),
  );
  const program = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const { stdout } = await execute(
    program,
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      launcher,
      "-Mode",
      launch ? "Connect" : "Check",
      "-OwnerId",
      String(process.pid),
    ],
    { env, signal, windowsHide: true, timeout: 58000, maxBuffer: 4096 },
  );
  const state = stdout.trim();
  return Object.hasOwn(descriptions, state) ? state : "unverified";
}

// Only Orca's desktop host implements statusBar.update. Never launch from a headless worker.
export function connectionController(orca, diagnose, windows = localWindows, pause = delay) {
  let flight,
    stopped = false,
    warned;
  const update = (values) => orca.host.call("statusBar.update", { id: item, ...values });
  const label = (state) => descriptions[state] ?? descriptions.unverified;
  const checking = { text: "Codex · 检查中", tone: "neutral", icon: "bot", visible: true };

  async function inspect(mode, signal) {
    let desktop = false;
    try {
      desktop = (await update(checking))?.ok === true;
    } catch {
      return "unsupported";
    }
    if (!desktop || signal.aborted) return "cancelled";
    let state;
    let auto = false;
    try {
      if (mode === "startup") {
        const setting = await orca.settings.get("autoStartCodex");
        auto = setting === true || setting == null;
      }
      if (signal.aborted) return "cancelled";
      state = await diagnose();
      if (signal.aborted) return "cancelled";
      const checkProcess = state === "noListener" || state === "unverified";
      if (checkProcess) {
        // A failed identity check must never be a reason to launch a second copy.
        const launch = state === "noListener" && (auto || mode === "connect");
        if (launch) await update({ ...checking, text: "Codex · 正在连接" });
        if (signal.aborted) return "cancelled";
        state = await windows(launch, signal);
      }
      // An existing listener can precede the Desktop window and project index, too.
      const loading = state === "incompatible" || state === "noIndex";
      if ((checkProcess && state === "ready") || (loading && mode === "startup")) {
        const until = Date.now() + 24000;
        for (const ms of checkProcess ? [0, 750, 1500, 3000, 5000] : [750, 1500]) {
          if (signal.aborted || Date.now() > until) break;
          if (ms) await pause(ms, undefined, { signal });
          if (signal.aborted) break;
          state = await diagnose();
          if (!["unverified", "incompatible", "noIndex"].includes(state)) break;
        }
      }
    } catch (e) {
      state = ["unsupported", "badHome"].includes(e?.message) ? e.message : "unverified";
    }
    if (signal.aborted || stopped) return "cancelled";
    if (!Object.hasOwn(descriptions, state)) state = "unverified";
    const [summary, body] = label(state);
    const ready = state === "ready";
    if (ready) warned = undefined;
    await update({
      text: "Codex · " + summary,
      tooltip: body,
      icon: ready ? "check" : "warning",
      tone: ready ? "success" : "warning",
      visible: !ready,
    }).catch(() => {});
    if (
      !signal.aborted &&
      !stopped &&
      !ready &&
      state !== warned &&
      (auto || (mode === "startup" && state !== "stopped"))
    ) {
      warned = state;
      await orca.host
        .call("notifications.show", { title: "Codex · " + summary, body })
        .catch(() => {});
    }
    return state;
  }

  function check(mode = "check") {
    if (stopped) return Promise.resolve("cancelled");
    if (flight) return flight.result;
    const controller = new AbortController();
    const result = inspect(mode, controller.signal).finally(() => {
      if (flight?.controller === controller) flight = undefined;
    });
    flight = { controller, result };
    return result;
  }

  function cancel() {
    flight?.controller.abort();
    flight = undefined;
  }
  const command = orca.commands.register("codex.connect", async () => {
    const state = await check("connect");
    return state === "cancelled" ? "连接检查已取消" : label(state)[1];
  });
  return {
    check,
    // The first panel joins the startup check; a later list refresh must never relaunch Codex.
    pending: () => flight?.result,
    changed(key) {
      cancel();
      if (!stopped) void check(key === "autoStartCodex" ? "startup" : "check").catch(() => {});
    },
    dispose() {
      stopped = true;
      cancel();
      command?.dispose?.();
    },
  };
}
