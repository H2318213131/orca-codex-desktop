import {
  atom,
  read,
  set,
  settings,
  plugin,
  Button,
  Heading,
  Row,
  Spinner,
  Stack,
  Text,
  Textarea,
  type PanelContext,
} from "orca";
import type { SkydiveCommand } from "./protocol";

type Operation = SkydiveCommand["op"];
export const skydiveOpen = atom(false);
const enabled = atom(false);
const state = atom("");
const pending = atom<Operation | null>(null);
const draft = atom("");
const needsCheck = atom(false);
export { draft, state };
let version = 0;
let lifetime: AbortSignal;
let sequence = 0;

export function setupSkydive(context: PanelContext) {
  lifetime = context.signal;
  async function sync() {
    const current = ++version;
    set(enabled, false);
    set(skydiveOpen, false);
    set(pending, null);
    set(state, "");
    const allowed = await settings.get("allowSkydive").catch(() => false);
    if (current === version && !context.signal.aborted) set(enabled, allowed === true);
  }
  context.subscriptions.push(
    settings.onDidChange(({ key }) => {
      if (key === "allowSkydive") void sync();
    }),
  );
  void sync();
}

const labels: Record<string, string> = {
  disconnected: "助手未连接。",
  declined: "已取消 Windows 授权，助手未连接。",
  disabled: "助手已关闭。",
  native: "增强模式请使用 Codex 项目标题栏的 Skydive 按钮管理助手。",
  closed: "浮窗未打开。",
  collapsed: "浮窗已折叠。",
  listening: "麦克风正在聆听，请先静音。",
  ready: "浮窗已就绪，麦克风已关闭。",
  running: "任务正在执行。",
  "running-sent": "已提交至 Skydive，任务正在执行。",
  paused: "任务因额度提醒暂停，继续将消耗额度。",
  draft: "浮窗中已有草稿，请先在电脑上处理。",
  "check-draft": "文字已填入浮窗，请在电脑上确认，勿重复发送。",
  "unknown-mic": "无法确认麦克风状态，请查看电脑浮窗。",
  "no-mic": "未找到麦克风，请查看电脑浮窗。",
  "changed-mic": "麦克风状态有变化，请核对浮窗。",
  focus: "请先在电脑展开浮窗并选中文字框。",
  readonly: "浮窗文字框暂时只读，请先在电脑上处理。",
  "missing-editor": "未找到文字框，请在电脑展开浮窗。",
  busy: "助手正在处理操作，请稍后刷新状态。",
  stale: "浮窗状态已变化，请刷新状态。",
  invalid: "请检查任务内容，最多输入 4000 个字符。",
  unavailable: "助手暂时不可用，请核对电脑上的 Skydive 再刷新状态。",
  unsupported: "此功能需要 Windows 和支持 Skydive 的 Codex Desktop。",
  unconfirmed: "操作结果不确定，请先在电脑上核对，勿重复操作。",
};

function primary(status: string) {
  switch (status) {
    case "disconnected":
    case "disabled":
    case "declined":
      return { op: "connect", title: "连接助手" } as const;
    case "closed":
    case "collapsed":
      return { op: "open", title: "打开浮窗并静音" } as const;
    case "listening":
      return { op: "mute", title: "停止聆听" } as const;
    case "paused":
      return { op: "continue", title: "继续（使用额度）" } as const;
    case "ready":
      return { op: "send", title: "发送到 Skydive" } as const;
  }
}

async function run(op: Operation) {
  if (!read(enabled) || !read(skydiveOpen) || read(pending) || lifetime.aborted) return;
  if (op !== "status" && op !== "stop" && op !== "disable" && primary(read(state))?.op !== op)
    return;
  const text = read(draft).trim();
  if (op === "send" && (!text || text.length > 4000)) return;
  const submitting = op === "send" || op === "continue";
  if (submitting && read(needsCheck)) return;
  const current = version;
  set(pending, op);
  // A settings change can discard the receipt while the helper is already acting.
  if (submitting) set(needsCheck, true);
  const request =
    Date.now().toString(36) + "-" + ++sequence + "-" + Math.random().toString(36).slice(2);
  const command: SkydiveCommand =
    op === "status" ? { op } : op === "send" ? { op, text, request } : { op, request };
  let next = op === "status" ? "unavailable" : "unconfirmed";
  try {
    const result = await plugin.request(
      "desktop",
      { kind: "skydive", command },
      { signal: lifetime, timeoutMs: op === "connect" ? 120000 : 30000 },
    );
    if ("skydive" in result) {
      next = Object.hasOwn(labels, result.skydive) ? result.skydive : "unconfirmed";
    } else if (
      "error" in result &&
      ["busy", "invalid", "stale", "unsupported", "unconfirmed"].includes(result.error)
    ) {
      next = result.error;
    }
  } catch {
    // A missing reply never means that a command failed to reach Windows.
  }
  if (current !== version || lifetime.aborted) return;
  if (submitting) set(needsCheck, next === "unconfirmed" || next === "check-draft");
  if (op === "send" && next === "running-sent" && read(draft).trim() === text) set(draft, "");
  set(state, next);
  set(pending, null);
}

export function SkydiveEntry() {
  if (!read(enabled)) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      onPress={() => {
        if (!read(enabled) || read(skydiveOpen) || lifetime.aborted) return;
        set(skydiveOpen, true);
        set(state, "");
        void run("status");
      }}
    >
      Skydive
    </Button>
  );
}

export function Skydive() {
  const status = read(state);
  const op = read(pending);
  const busy = op !== null;
  const task = read(draft);
  const action = primary(status);
  const connect = action?.op === "connect";
  const canClose = !connect && status !== "";
  const verify = read(needsCheck) && (status === "ready" || status === "paused");
  return (
    <Stack gap="md">
      <Row justify="between" wrap>
        <Heading>Skydive</Heading>
        <Button variant="ghost" disabled={busy} onPress={() => set(skydiveOpen, false)}>
          返回会话
        </Button>
      </Row>
      {status === "native" || status === "unsupported" ? (
        <Text>{labels[status]}</Text>
      ) : (
        <Stack gap="sm">
          <Text tone="warning">任务会共享屏幕并操作这台电脑，请留意执行过程。</Text>
          {connect ? (
            <Text>点击「连接助手」将请求 Windows 管理员授权（UAC），仅提升专用助手的权限。</Text>
          ) : null}
          {busy ? (
            <Spinner label={op === "connect" ? "请在 Windows 确认授权…" : "正在等待助手响应…"} />
          ) : (
            <Text>{labels[status]}</Text>
          )}
          <Textarea
            label="Skydive 任务"
            placeholder="输入要在这台电脑上完成的任务"
            rows={4}
            maxLength={4000}
            value={task}
            disabled={busy}
            onChange={(value) => set(draft, value)}
          />
          {verify && !busy ? (
            <Stack gap="xs">
              <Text tone="warning">上次操作未确认，请先核对浮窗和任务记录，避免重复提交。</Text>
              <Button variant="outline" onPress={() => set(needsCheck, false)}>
                已核对浮窗
              </Button>
            </Stack>
          ) : null}
          {action ? (
            <Button
              disabled={busy || verify || (action.op === "send" && !task.trim())}
              onPress={() => void run(action.op)}
            >
              {action.title}
            </Button>
          ) : null}
          <Row gap="sm" wrap>
            {["running", "running-sent", "paused", "listening"].includes(status) ? (
              <Button tone="danger" disabled={busy} onPress={() => void run("stop")}>
                停止任务
              </Button>
            ) : null}
            <Button variant="outline" disabled={busy} onPress={() => void run("status")}>
              刷新状态
            </Button>
            {canClose ? (
              <Button variant="ghost" disabled={busy} onPress={() => void run("disable")}>
                关闭助手
              </Button>
            ) : null}
          </Row>
          {canClose ? (
            <Text size="xs" muted>
              关闭助手不会停止正在执行的任务。
            </Text>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}
