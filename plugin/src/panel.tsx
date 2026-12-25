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
import type { Action, Catalog, Chat, Page } from "./protocol";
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
const drafts = atom<Record<string, string>>({});
const uncertain = atom(false);
const view = atom("all");
const diagnostic = atom("");
export { catalog, selection, transcript };
let generation = 0;
let lifetime: AbortSignal | undefined;
export function setup(context: PanelContext) {
  lifetime = context.signal;
  setupSkydive(context);
  context.subscriptions.push(
    settings.onDidChange(async ({ key }) => {
      if (key === "codexHome") {
        generation++;
        back();
        set(drafts, {});
        set(catalog, null);
        set(pending, false);
        set(diagnostic, "");
        set(filter, "");
        set(search, "");
        set(view, "all");
        void run({ kind: "list" });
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
  void run({ kind: "list" });
  return () => {
    generation++;
    showSessionView(null);
    lifetime = undefined;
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
  set(drafts, { ...read(drafts), [key()]: text });
}
function back() {
  showSessionView(null);
  set(choosingProject, false);
  set(transcript, null);
  set(selection, null);
  set(draftProject, null);
  set(notice, "");
  set(uncertain, false);
}
async function run(action: Action, next?: Chat) {
  if (read(pending)) return;
  if (action.kind !== "diagnose") showSessionView(null);
  set(choosingProject, false);
  const attempt = generation;
  const signal = lifetime;
  set(pending, true);
  set(notice, "");
  const writing = action.kind === "create" || action.kind === "send";
  try {
    const answer = await plugin.request("desktop", action, {
      signal,
      timeoutMs: writing || action.kind === "list" || action.kind === "connect" ? 120000 : 60000,
    });
    if (attempt !== generation || signal?.aborted) return;
    if ("diagnostic" in answer) {
      set(diagnostic, answer.diagnostic);
    } else if ("error" in answer) {
      if (action.kind === "diagnose" || answer.error === "offline") set(diagnostic, "");
      if (answer.error === "unconfirmed") set(uncertain, true);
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
      set(diagnostic, "");
      if (
        !["", "chats"].includes(read(filter)) &&
        !answer.projects.some((p) => p.id === read(filter))
      )
        set(filter, "");
      set(catalog, answer);
      set(offset, 0);
    } else if ("messages" in answer) {
      if (next) set(selection, next);
      set(transcript, answer);
      set(uncertain, false);
    } else if ("id" in answer) {
      edit("");
      if (action.kind === "create") {
        const item = {
          id: answer.id,
          title: "新聊天",
          group: action.project ?? "chats",
          active: true,
        };
        set(selection, item);
        set(draftProject, null);
      }
      set(transcript, null);
      set(notice, "已送达。点击刷新查看最新回复。");
    }
  } catch {
    if (attempt !== generation || signal?.aborted) return;
    if (writing) set(uncertain, true);
    set(
      notice,
      writing
        ? labels.unconfirmed!
        : action.kind === "configure"
          ? labels.settingsUnknown!
          : "无法连接插件进程，请检查插件授权后重试。",
    );
  } finally {
    if (attempt === generation) set(pending, false);
  }
}
function open(chat: Chat) {
  return run({ kind: "read", id: chat.id }, chat);
}
function submit(chat: Chat | null, draft: string | null, text: string) {
  const entered = text.trim();
  if (!entered.startsWith("/"))
    return run(
      chat ? { kind: "send", id: chat.id, text } : { kind: "create", project: draft || null, text },
    );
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
        (scope === "recent" && t.recent) ||
        (scope === "pinned" && t.pinned) ||
        (scope === "active" && t.active)) &&
      (!group || t.group === group) &&
      [t.project, t.title].join(" ").toLowerCase().includes(query),
  );
  const value = read(drafts)[key()] ?? "";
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
      {busy ? <Spinner label="正在连接本机…" /> : null}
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
              disabled={busy}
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
              <Text muted size="sm">
                {page.active ? activity(page.state) + " · 刷新查看进度" : "最近的对话"}
              </Text>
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
              {page.partial ? (
                <Text muted size="xs">
                  节选最近消息，完整记录请在官方 Desktop 中查看。
                </Text>
              ) : null}
              {page.messages.map((m, i) => (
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
                  (!!page?.active && !value.trim().startsWith("/")) ||
                  read(uncertain) ||
                  !!(chat && !page)
                }
                onPress={() => void submit(chat, draft, value)}
              >
                {page?.active && !value.trim().startsWith("/") ? "等待当前回合结束" : "发送"}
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
