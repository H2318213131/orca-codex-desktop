import {
  atom,
  read,
  set,
  plugin,
  settings,
  Stack,
  Row,
  Heading,
  Text,
  Badge,
  Button,
  Input,
  Select,
  Textarea,
  List,
  ListItem,
  Card,
  Separator,
  RelativeTime,
  Spinner,
  Collapsible,
  Markdown,
  Progress,
  type PanelContext,
} from "orca";
import type { Action, Catalog, Chat, Page, Reply } from "./protocol";
import {
  createNonSecureContextUuid,
  createCodexSubmission,
  codexSubmissionAccepted,
} from "./submission";
import { followChat } from "./follow";
import { liveMessages, textWindows } from "./timeline";
import { setupSkydive, Skydive, SkydiveEntry, skydiveOpen } from "./Skydive";
import { SessionControls, showSessionView } from "./SessionControls";

const catalog = atom<Catalog | null>(null);
const selection = atom<Chat | null>(null);
const draftProject = atom<string | null>(null);
const choosingProject = atom(false);
const transcript = atom<Page | null>(null);
const pending = atom(false);
const notice = atom("");
const search = atom("");
const filter = atom("");
const offset = atom(0);
const drafts = atom<Record<string, { text: string }>>({});
const view = atom("all");
const diagnostic = atom("");
export { catalog, selection, transcript };
let generation = 0;
const older = atom<Page | null>(null);
const portion = atom(0);
const replies = atom<Reply[]>([]);
const uncertain = atom<Record<string, boolean>>({});
const submissions = new Map<string, ReturnType<typeof createCodexSubmission>>();
let context: PanelContext | undefined;
let live: ReturnType<typeof followChat> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let settle: ReturnType<typeof setTimeout> | undefined;
let opening: { id: string; visit: number } | undefined;
let wasVisible = false;

function visible() {
  return !!context && !context.signal.aborted && read(context.visible) && !read(skydiveOpen);
}
function disconnect() {
  if (opening && !context?.signal.aborted) {
    void plugin.request("desktop", { kind: "leave", ...opening }).catch(() => {});
  }
  opening = undefined;
  live?.stop();
  live = undefined;
  clearTimeout(retry);
  clearTimeout(settle);
}
function forgetPage() {
  disconnect();
  set(older, null);
  set(portion, 0);
  set(transcript, null);
  set(replies, []);
}
function forgetOwner() {
  back();
  submissions.clear();
  set(uncertain, {});
  set(drafts, {});
  set(catalog, null);
  set(filter, "");
  set(search, "");
  set(view, "all");
  set(diagnostic, "");
}
function revoked() {
  forgetOwner();
  set(notice, "账号或会话访问权限有变化，请重新读取目录。");
}

// Orca exposes visibility as a read-only atom. React to its transition after rendering.
function syncVisibility() {
  const shown = visible();
  if (shown === wasVisible) return;
  const mounted = context;
  queueMicrotask(() => {
    if (
      !mounted ||
      context !== mounted ||
      mounted.signal.aborted ||
      shown !== visible() ||
      shown === wasVisible
    )
      return;
    wasVisible = shown;
    if (!shown) {
      generation++;
      forgetPage();
      showSessionView(null);
      set(pending, false);
    } else {
      const chat = read(selection);
      if (chat) void open(chat);
      else if (read(draftProject) === null) void run({ kind: "list" });
    }
  });
}

export function setup(mounted: PanelContext) {
  context = mounted;
  wasVisible = visible();
  setupSkydive(context);
  context.subscriptions.push(
    settings.onDidChange(async ({ key }) => {
      if (key === "codexHome") {
        forgetOwner();
        if (visible()) void run({ kind: "list" });
        return;
      }
      if (key === "allowSend") {
        const enabled = (await settings.get("allowSend")) === true;
        const current = read(catalog),
          page = read(transcript);
        if (current) set(catalog, { ...current, enabled });
        if (page) set(transcript, { ...page, enabled });
      }
      if (key === "allowSessionChanges" || key === "allowSend") showSessionView(null);
      if (key === "recentRange" && read(catalog) && !read(selection) && read(draftProject) === null)
        void run({ kind: "list" });
    }),
  );
  if (wasVisible) void run({ kind: "list" });
  return () => {
    generation++;
    disconnect();
    submissions.clear();
    showSessionView(null);
    context = undefined;
  };
}
const diagnoses: Record<string, string> = {
  ready: "已核验官方桌面应用，项目目录可用。",
  noListener: "本机 19643 端口没有响应。",
  stopped: "Codex Desktop 尚未运行。可以在此启动并连接。",
  normal: "Codex 正在普通模式运行。请先保存工作，从系统托盘退出 Codex，再点「启动并连接」。",
  notInstalled: "没有找到受支持的 Codex Desktop。请检查此 Windows 用户安装的官方商店版。",
  launchFailed: "Windows 未能启动官方应用。请检查商店应用和脚本运行策略。",
  portConflict: "本机 19643 端口已被占用，未能验证为官方 Codex。插件不会结束其他进程。",
  timeout: "连接 Codex 超时。等主页打开后重新检查。",
  cancelled: "连接检查已取消。",
  badHome: "请在插件设置中核对 Codex 数据目录。",
  unsupported: "需要 Windows 上的 Orca 桌面应用。",
  unverified:
    "端口有响应，但未能核验官方应用或建立连接。请检查端口占用及应用版本，不要连接其他程序。",
  noIndex: "已连接桌面应用，但找不到可用的会话索引。请检查插件设置中的 Codex 数据目录。",
  incompatible:
    "已检测到 Codex，暂时无法读取会话。等主页加载完再试，仍失败时请检查插件与 Codex 的版本兼容性。",
};
function activity(state?: string) {
  return state === "waiting" ? "等待回答" : state === "permission" ? "等待审批" : "进行中";
}
const labels: Record<string, string> = {
  settingsLocked: "会话设置尚未获准更改，请核对插件设置。",
  settingsUnknown: "无法确认设置是否已更改。请重新读取或在 Codex Desktop 核对。",
  unsupported: "需要 Windows 系统和受支持的官方 Codex 商店版。",
  badHome: "请填写本机 Codex 数据目录的绝对路径，或留空使用默认值。",
  offline: "连接已断开。请检查 Codex 状态，点击「启动并连接」重试。",
  invalid: "请输入普通文本。独立面板不执行斜杠命令。",
  stale: "目录有变化，请刷新后再选择会话。",
  readOnly: "在 Orca 插件设置里开启「允许在独立面板发送消息」后再刷新。",
  busy: "会话或连接正忙，请刷新查看状态。",
  cancelled: "已取消。请检查插件设置并刷新会话。",
  unavailable: "当前无法发送。请检查电脑端连接、会话状态和版本兼容性，草稿已保留。",
  unconfirmed: "无法确认是否已发送。请先在官方 Desktop 核实，避免重复提交。",
};
function key() {
  return read(selection)?.id ?? "new:" + read(draftProject);
}
function edit(text: string) {
  set(drafts, { ...read(drafts), [key()]: { text } });
}
function back() {
  generation++;
  forgetPage();
  set(pending, false);
  showSessionView(null);
  set(choosingProject, false);
  set(selection, null);
  set(draftProject, null);
  set(notice, "");
}
function applyPage(chat: Chat, page: Page) {
  const delivered = page.receipt;
  if (delivered) submissions.get(chat.id)?.receive(delivered.request, delivered.state);
  const patch = {
    active: page.active || page.state === "waiting" || page.state === "permission",
    state: page.state,
    unread: page.unread,
  };
  const previous = read(selection);
  set(selection, { ...(previous?.id === chat.id ? previous : chat), ...patch });
  set(transcript, page);
}

function disconnected(chat: Chat, reason: string, failures: number) {
  if (reason === "revoked") return revoked();
  forgetPage();
  showSessionView(null);
  if (!visible() || reason === "closed") return;
  const delay = [1000, 3500, 10000][failures];
  const message = reason === "unlisted" ? "此会话暂时不在当前账号的目录中。" : labels.offline!;
  set(notice, delay ? "暂时无法读取，正在重新连接…" : message);
  if (delay) {
    const current = generation;
    retry = setTimeout(() => {
      if (current === generation && visible() && read(selection)?.id === chat.id)
        void open(chat, failures + 1);
    }, delay);
  }
}

async function open(chat: Chat, failures = 0) {
  if (!visible()) return;
  const attempt = ++generation;
  const signal = context!.signal;
  const current = () => attempt === generation && visible();
  if (read(selection)?.id !== chat.id) forgetPage();
  else disconnect();
  set(selection, chat);
  set(older, null);
  set(portion, 0);
  set(notice, "");
  set(pending, true);
  showSessionView(null);
  opening = { id: chat.id, visit: attempt };
  try {
    const answer = await plugin.request(
      "desktop",
      { kind: "read", ...opening },
      { signal, timeoutMs: 60000 },
    );
    if (opening?.visit === attempt) opening = undefined;
    if (!current()) {
      if ("messages" in answer && answer.token && !signal.aborted)
        void plugin
          .request("desktop", { kind: "leave", id: chat.id, token: answer.token })
          .catch(() => {});
      return;
    }
    if (!("messages" in answer)) {
      const error = "error" in answer ? answer.error : "offline";
      if (error === "stale") {
        back();
        await run({ kind: "list" });
        set(notice, labels.stale!);
        return;
      }
      return disconnected(chat, error, failures);
    }
    set(replies, []);
    applyPage(chat, answer);
    if (answer.token) {
      let checked = false;
      live = followChat(
        chat.id,
        answer.token,
        signal,
        current,
        (page) => {
          if (!current()) return;
          const prior = read(transcript);
          const tail = read(replies).filter(
            (row) =>
              row.turnId === page.latestTurnId &&
              !page.messages.some(
                (m) =>
                  m.turnId === row.turnId &&
                  m.id === row.itemId &&
                  m.text.length >= row.text.length,
              ),
          );
          set(replies, tail);
          applyPage(chat, { ...page, sides: prior?.sides ?? [] });
          if (!page.active && tail.length && !checked) {
            checked = true;
            settle = setTimeout(() => {
              if (current()) void live?.refresh();
            }, 500);
          } else if (page.active) checked = false;
        },
        (rows) => {
          if (current()) set(replies, rows);
        },
        (reason) => {
          if (attempt === generation) disconnected(chat, reason, failures);
        },
      );
    }
  } catch {
    if (current()) disconnected(chat, "offline", failures);
  } finally {
    if (generation === attempt) set(pending, false);
  }
}

async function earlier(chat: Chat, page: Page) {
  if (!page.before || read(pending) || !visible()) return;
  const attempt = generation;
  set(pending, true);
  try {
    const answer = await plugin.request(
      "desktop",
      {
        kind: "older",
        id: chat.id,
        before: page.before,
        ...(page.token ? { token: page.token } : {}),
      },
      { signal: context!.signal, timeoutMs: 60000 },
    );
    if (generation !== attempt || !visible()) return;
    if ("messages" in answer) {
      set(older, answer);
      set(portion, 0);
      set(notice, "");
    } else if ("error" in answer && (answer.error === "revoked" || answer.error === "unlisted")) {
      disconnected(chat, answer.error, 0);
    } else set(notice, "更早的消息暂时不可用，可以返回最新消息后重试。");
  } catch {
    if (generation === attempt) set(notice, "无法读取更早的消息，当前内容已保留。");
  } finally {
    if (generation === attempt) set(pending, false);
  }
}

function acknowledge(scope: string) {
  const sent = submissions.get(scope);
  sent?.clear(sent.snapshot()?.request);
  submissions.delete(scope);
  set(uncertain, { ...read(uncertain), [scope]: false });
  set(notice, "");
}

async function sendText(chat: Chat | null, draft: string | null, text: string) {
  const scope = key();
  const before = read(drafts)[scope];
  if (read(pending) || !visible() || !before || read(uncertain)[scope] || submissions.has(scope))
    return;
  const signal = context!.signal;
  const attempt = generation;
  const request = createNonSecureContextUuid();
  const action: Action = chat
    ? { kind: "send", id: chat.id, text, request }
    : { kind: "create", project: draft || null, text, request };
  const sent = createCodexSubmission();
  submissions.set(scope, sent);
  set(pending, true);
  set(notice, "");
  showSessionView(null);
  let created: string | undefined;
  let failure = "unconfirmed";
  const result = await sent.send(
    request,
    async () => {
      const answer = await plugin.request("desktop", action, { signal, timeoutMs: 120000 });
      if ("id" in answer && (!chat || answer.id === chat.id)) {
        created = answer.id;
        return "started";
      }
      if ("error" in answer) failure = answer.error;
      return failure === "unconfirmed" ? "unknown" : "unavailable";
    },
    () => {
      if (signal.aborted || submissions.get(scope) !== sent) return;
      if (read(drafts)[scope] === before) {
        const next = { ...read(drafts) };
        delete next[scope];
        set(drafts, next);
      }
      submissions.delete(scope);
      set(uncertain, { ...read(uncertain), [scope]: false });
      if (key() === scope) set(notice, "已送达。");
    },
  );
  if (signal.aborted) return;
  if (submissions.get(scope) === sent) {
    if (result === "unknown") set(uncertain, { ...read(uncertain), [scope]: true });
    else submissions.delete(scope);
  }
  if (attempt !== generation) return;
  set(pending, false);
  if (!codexSubmissionAccepted(result)) {
    if (failure === "revoked") return revoked();
    set(notice, labels[failure] ?? labels.unconfirmed!);
    return;
  }
  if (!chat && created) {
    set(draftProject, null);
    await open({ id: created, title: "新聊天", group: draft || "chats", active: true });
  } else if (chat && !live) await open(chat);
}

async function run(action: Action) {
  if (read(pending)) return;
  if (action.kind !== "diagnose") showSessionView(null);
  set(choosingProject, false);
  const attempt = generation;
  const signal = context?.signal;
  set(pending, true);
  set(notice, "");
  try {
    const answer = await plugin.request("desktop", action, {
      signal,
      timeoutMs: action.kind === "list" || action.kind === "connect" ? 120000 : 60000,
    });
    if (attempt !== generation || signal?.aborted) return;
    if ("diagnostic" in answer) {
      set(diagnostic, answer.diagnostic);
    } else if ("error" in answer) {
      if (action.kind === "diagnose" || answer.error === "offline") set(diagnostic, "");
      if (answer.error === "revoked") return revoked();
      set(notice, labels[answer.error] ?? "操作未完成，请刷新重试。");
    } else if (action.kind === "inspect" && ("menu" in answer || "lines" in answer)) {
      if (read(selection)?.id === action.id)
        showSessionView({ ...answer, id: action.id, section: action.section });
    } else if (action.kind === "configure" && "updated" in answer) {
      const current = read(selection);
      if (!current || current.id !== action.id) return;
      if (action.option === "rename") set(selection, { ...current, title: action.value });
      if (action.option === "pin") set(selection, { ...current, pinned: action.value === "true" });
      set(notice, "已更新当前会话。");
      const details = await plugin.request(
        "desktop",
        { kind: "inspect", section: "options", id: action.id },
        { signal, timeoutMs: 60000 },
      );
      if (attempt !== generation || signal?.aborted || read(selection)?.id !== action.id) return;
      if ("menu" in details) showSessionView({ ...details, id: action.id });
      else set(notice, "更改已确认，重新读取会话设置失败。");
    } else if ("threads" in answer) {
      if (answer.reset) forgetOwner();
      set(diagnostic, "");
      if (
        !["", "chats"].includes(read(filter)) &&
        !answer.projects.some((p) => p.id === read(filter))
      )
        set(filter, "");
      set(catalog, answer);
      set(offset, 0);
    }
  } catch {
    if (attempt !== generation || signal?.aborted) return;
    set(
      notice,
      action.kind === "configure"
        ? labels.settingsUnknown!
        : "无法连接插件进程，请检查插件授权后重试。",
    );
  } finally {
    if (attempt === generation) set(pending, false);
  }
}
function submit(chat: Chat | null, draft: string | null, text: string) {
  const entered = text.trim();
  if (!entered.startsWith("/")) return sendText(chat, draft, text);
  const name = entered.toLowerCase();
  if (name === "/new" || name === "/chat" || name === "/project") {
    if (name === "/project") {
      if (!read(catalog)?.projects.length) {
        set(notice, "没有可用项目，请先在 Codex Desktop 添加项目。");
        return;
      }
      showSessionView(null);
      set(notice, "");
      set(choosingProject, true);
      return;
    }
    if (name === "/new" && chat && !chat.group) {
      set(notice, "未确认所属项目，请用 /project 或 /chat 选择新会话位置。");
      return;
    }
    const group = name === "/chat" ? "" : (chat?.group ?? draft);
    if (group && group !== "chats" && !read(catalog)?.projects.some((p) => p.id === group)) {
      set(notice, "未找到此会话的项目，请在列表中重新选择。");
      return;
    }
    const target = group && group !== "chats" ? group : "";
    edit("");
    back();
    set(draftProject, target);
    return;
  }
  if (chat) {
    const section =
      name === "/mcp"
        ? "mcp"
        : name === "/status"
          ? "status"
          : [
                "/permissions",
                "/model",
                "/reasoning",
                "/effort",
                "/fast",
                "/rename",
                "/pin",
                "/plan",
              ].includes(name)
            ? "options"
            : null;
    if (section) {
      edit("");
      return run({ kind: "inspect", id: chat.id, section });
    }
  }
  set(notice, "当前面板不支持此命令，已保留草稿。");
}

export default function Panel() {
  syncVisibility();
  if (read(skydiveOpen)) return <Skydive />;
  const data = read(catalog),
    chat = read(selection),
    draft = read(draftProject);
  const page = read(transcript),
    busy = read(pending),
    info = read(notice);
  const status = read(diagnostic),
    usage = page?.usage,
    scope = read(view);
  const remaining =
    usage && usage.used !== null && usage.limit !== null && usage.limit > 0
      ? Math.max(0, Math.min(100, Math.round((1 - usage.used / usage.limit) * 100)))
      : null;
  const query = read(search).trim().toLowerCase(),
    group = read(filter),
    start = read(offset);
  const all = (data?.threads ?? []).filter(
    (t) =>
      (scope === "all" ||
        (scope === "unread" && t.unread) ||
        (scope === "recent" && t.recent) ||
        (scope === "pinned" && t.pinned) ||
        (scope === "active" && t.active)) &&
      (!group || t.group === group) &&
      [t.project, t.title].join(" ").toLowerCase().includes(query),
  );
  const value = read(drafts)[key()]?.text ?? "";
  const prior = read(older);
  const shown = prior ?? page;
  const windows = textWindows(prior?.messages ?? (page ? liveMessages(page, read(replies)) : []));
  const position = Math.min(read(portion), windows.length - 1);
  const messages = windows[windows.length - 1 - position]!;
  const checking = read(uncertain)[key()] === true;
  const needsInput = page?.state === "waiting" || page?.state === "permission";
  const canCompose = !page?.active && !needsInput;
  const writingAllowed = page?.enabled ?? data?.enabled ?? false;
  const project = data?.projects.find((p) => p.id === (draft ?? group));
  const refresh = () => (chat ? open(chat) : run({ kind: "list" }));
  return (
    <Stack gap="md">
      <Row justify="between" wrap>
        <Heading>Codex Desktop</Heading>
        {data ? (
          <Badge tone={writingAllowed ? "success" : "neutral"}>
            {writingAllowed ? "可发送" : "只读"}
          </Badge>
        ) : null}
        <SkydiveEntry />
      </Row>
      {busy ? (
        <Spinner label={chat ? (page ? "正在处理…" : "正在读取会话…") : "正在连接本机…"} />
      ) : null}
      {info ? (
        <Text tone={info.startsWith("已送达") || info.startsWith("已更新") ? "success" : "warning"}>
          {info}
        </Text>
      ) : null}
      {status ? (
        <Text tone={status === "ready" ? "success" : "warning"}>
          {diagnoses[status] ?? "请重新检查连接。"}
        </Text>
      ) : null}
      {data && ((status && status !== "ready") || info === labels.offline) ? (
        <Button variant="outline" disabled={busy} onPress={() => void run({ kind: "connect" })}>
          启动并连接
        </Button>
      ) : null}
      {!data ? (
        <Stack gap="md">
          {!busy ? (
            <Stack gap="sm">
              <Row gap="sm" wrap>
                <Button onPress={() => void run({ kind: "connect" })}>启动并连接</Button>
                <Button variant="outline" onPress={() => void refresh()}>
                  重新检查
                </Button>
              </Row>
              <Text muted size="xs">
                仅在 Codex 未运行时启动本机调试。已有任务不会被中断。
              </Text>
            </Stack>
          ) : null}
          <Collapsible title="安装位置与数据目录">
            <Text>
              插件从当前用户的 Windows 商店注册信息中查找应用，仅连接 127.0.0.1:19643。使用自定义
              CODEX_HOME 时，在插件设置中填写数据目录，不要填写 exe 的位置。
            </Text>
          </Collapsible>
        </Stack>
      ) : chat || draft !== null ? (
        <Stack gap="md">
          <Row justify="between">
            <Button
              variant="ghost"
              disabled={busy && !chat}
              onPress={() => {
                back();
                void run({ kind: "list" });
              }}
            >
              返回列表
            </Button>
            {chat ? (
              <Button variant="outline" disabled={busy} onPress={() => void refresh()}>
                刷新
              </Button>
            ) : null}
          </Row>
          <Heading level={2}>
            {chat?.title ?? (project ? "新会话 · " + project.name : "新聊天")}
          </Heading>
          {page ? (
            <Stack gap="sm">
              <Row gap="sm" wrap>
                <Text muted size="sm">
                  {page.active || needsInput ? activity(page.state) : "最近的对话"}
                </Text>
                {page.token ? <Badge tone="success">实时更新</Badge> : <Badge>手动刷新</Badge>}
                {page.unread ? <Badge tone="warning">未读</Badge> : null}
              </Row>
              {needsInput ? (
                <Text muted size="xs">
                  请在官方 Codex Desktop 中处理这项请求。
                </Text>
              ) : null}
              {remaining !== null ? (
                <Progress label={"上下文剩余 " + remaining + "%"} value={remaining} />
              ) : null}
              {chat ? <SessionControls chat={chat} busy={busy} run={run} /> : null}
              {usage &&
              (usage.model ||
                usage.used !== null ||
                usage.input !== null ||
                usage.spent !== null) ? (
                <Collapsible title={usage.model || "Token 用量"}>
                  <Stack gap="xs">
                    <Text>
                      上下文占用 {usage.used ?? "未知"} / {usage.limit ?? "未知"}
                    </Text>
                    <Text>
                      最近请求 · 输入 {usage.input ?? "未知"} · 输出 {usage.output ?? "未知"}
                    </Text>
                    <Text>
                      其中缓存 {usage.cached ?? "未知"} · 推理 {usage.reasoning ?? "未知"}
                    </Text>
                    <Text>会话累计 {usage.spent ?? "未知"}</Text>
                  </Stack>
                </Collapsible>
              ) : null}
              {chat && shown && (shown.before || prior || windows.length > 1) ? (
                <Row gap="sm" wrap>
                  {shown.before || position + 1 < windows.length ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onPress={() => {
                        if (position + 1 < windows.length) set(portion, position + 1);
                        else void earlier(chat, shown);
                      }}
                    >
                      更早的消息
                    </Button>
                  ) : null}
                  {position > 0 ? (
                    <Button variant="ghost" onPress={() => set(portion, position - 1)}>
                      较新的消息
                    </Button>
                  ) : null}
                  {prior || position > 0 ? (
                    <Button
                      variant="ghost"
                      onPress={() => {
                        set(older, null);
                        set(portion, 0);
                      }}
                    >
                      返回最新
                    </Button>
                  ) : null}
                </Row>
              ) : null}
              {shown?.partial ? (
                <Text muted size="xs">
                  官方应用仅返回了部分内容。
                </Text>
              ) : null}
              {messages.length === 0 && prior ? <Text muted>这页没有文字消息。</Text> : null}
              {messages.map((m, i) => (
                <Card key={String(i)} title={m.user ? "你" : "Codex"}>
                  {m.user ? <Text>{m.text}</Text> : <Markdown content={m.text} />}
                </Card>
              ))}
              {page.sides.length ? (
                <List label="侧聊">
                  {page.sides.map((s) => (
                    <ListItem
                      key={s.id}
                      title={"/btw · " + s.title}
                      disabled={busy}
                      onPress={() => void open(s)}
                    />
                  ))}
                </List>
              ) : null}
            </Stack>
          ) : null}
          {writingAllowed ? (
            <Stack gap="sm">
              {checking ? (
                <Card title="发送结果待核对">
                  <Text>请先在官方应用核对这条消息。核对后可继续编辑，不会自动重发。</Text>
                  <Button variant="outline" onPress={() => acknowledge(key())}>
                    我已在官方应用核对
                  </Button>
                </Card>
              ) : null}
              <Textarea
                label="消息"
                rows={4}
                maxLength={8000}
                value={value}
                disabled={busy || read(choosingProject)}
                onChange={edit}
                placeholder="输入消息"
              />
              {read(choosingProject) ? (
                <Card title="选择新会话项目">
                  <Select
                    label="项目"
                    value="*"
                    options={[
                      { value: "*", label: "选择项目" },
                      ...data.projects.slice(0, 498).map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    onChange={(id) => {
                      if (!data.projects.some((p) => p.id === id) || !read(choosingProject)) return;
                      edit("");
                      back();
                      set(draftProject, id);
                    }}
                  />
                  <Button variant="ghost" onPress={() => set(choosingProject, false)}>
                    取消
                  </Button>
                </Card>
              ) : null}
              <Button
                disabled={
                  busy ||
                  read(choosingProject) ||
                  !value.trim() ||
                  (!canCompose && !value.trim().startsWith("/")) ||
                  checking ||
                  !!(chat && !page)
                }
                onPress={() => void submit(chat, draft, value)}
              >
                {!canCompose && !value.trim().startsWith("/")
                  ? needsInput
                    ? "等待处理"
                    : "等待当前回合结束"
                  : "发送"}
              </Button>
            </Stack>
          ) : (
            <Text muted>可在插件设置中允许手动发送。</Text>
          )}
        </Stack>
      ) : (
        <Stack gap="sm">
          <Input
            label="搜索"
            type="search"
            labelHidden
            placeholder="搜索项目或会话"
            value={read(search)}
            onChange={(s) => {
              set(search, s);
              set(offset, 0);
            }}
          />
          <Select
            label="范围"
            value={scope}
            options={[
              { value: "all", label: "全部" },
              { value: "recent", label: data.recentLabel ?? "最近" },
              { value: "active", label: "进行中与待处理" },
              { value: "unread", label: "未读" },
              ...(data.threads.some((t) => t.pinned) || scope === "pinned"
                ? [{ value: "pinned", label: "置顶" }]
                : []),
            ]}
            onChange={(s) => {
              set(view, s);
              set(offset, 0);
            }}
          />
          <Select
            label="项目"
            value={group || "*"}
            options={[
              { value: "*", label: "全部会话" },
              { value: "chats", label: "无项目聊天" },
              ...data.projects.slice(0, 498).map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(s) => {
              set(filter, s === "*" ? "" : s);
              set(offset, 0);
            }}
          />
          <Row justify="between">
            <Button variant="outline" disabled={busy} onPress={() => void refresh()}>
              刷新目录
            </Button>
            <Button variant="ghost" disabled={busy} onPress={() => void run({ kind: "diagnose" })}>
              检查连接
            </Button>
            {data.enabled ? (
              <Button
                disabled={busy}
                onPress={() => {
                  set(notice, "");
                  set(draftProject, project?.id ?? "");
                }}
              >
                {project ? "项目内新建" : "新聊天"}
              </Button>
            ) : null}
          </Row>
          {!data.enabled ? (
            <Text muted size="xs">
              要发消息，可在插件设置中允许手动发送，然后刷新目录。
            </Text>
          ) : null}
          <Separator />
          <Text muted size="sm">
            {all.length + " 条会话"}
          </Text>
          <List label="会话">
            {all.slice(start, start + 24).map((t) => (
              <ListItem
                key={t.id}
                title={(t.pinned ? "置顶 · " : "") + t.title}
                description={t.project || "Codex"}
                disabled={busy}
                onPress={() => void open(t)}
              >
                <Row gap="xs">
                  {t.unread ? <Badge tone="warning">未读</Badge> : null}
                  {t.active ? <Badge tone="warning">{activity(t.state)}</Badge> : null}
                  {t.updated ? <RelativeTime at={t.updated} /> : null}
                </Row>
              </ListItem>
            ))}
          </List>
          {all.length > 24 ? (
            <Row justify="between">
              <Button
                variant="ghost"
                disabled={busy || start === 0}
                onPress={() => set(offset, start - 24)}
              >
                上一页
              </Button>
              <Button
                variant="ghost"
                disabled={busy || start + 24 >= all.length}
                onPress={() => set(offset, start + 24)}
              >
                下一页
              </Button>
            </Row>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}
