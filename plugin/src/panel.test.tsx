import { afterEach, assert, mockHost, mount, test, type TestPanel } from "orca/testing";
import { settings } from "orca";
import * as ui from "./panel";
import type { Action, SkydiveCommand } from "./protocol";
let panel: TestPanel | undefined;
afterEach(() => panel?.unmount());
const data = {
  enabled: true,
  projects: [{ id: "a", name: "Alpha" }],
  threads: [{ id: "t", title: "Question", group: "a", project: "Alpha" }],
};
test("opening the panel reads only the directory and preserves an unsent draft on refusal", async () => {
  const calls: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          calls.push(action);
          if (action.kind === "list") return data;
          if (action.kind === "read")
            return {
              enabled: true,
              active: false,
              sides: [],
              partial: false,
              messages: [{ user: false, text: "Fixture answer" }],
            };
          return { error: "unconfirmed" };
        },
      },
    }),
  });
  assert.deepEqual(calls, [{ kind: "list" }]);
  await panel.press({ testId: "t" });
  assert.ok(panel.find({ text: "Fixture answer" }));
  await panel.type({ label: "消息" }, "Keep me");
  await panel.press({ text: "发送" });
  assert.equal(panel.valueOf({ label: "消息" }), "Keep me");
  const sent = calls.at(-1);
  if (sent?.kind !== "send") throw Error("expected an explicit send");
  assert.ok(/^[0-9a-f-]{36}$/.test(sent.request));
  assert.deepEqual(sent, { kind: "send", id: "t", text: "Keep me", request: sent.request });
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});
test("no project is selected implicitly", async () => {
  let sent: Action | undefined;
  const opened: string[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          if (action.kind === "list") return data;
          if (action.kind === "read") {
            opened.push(action.id);
            return { messages: [], active: true, enabled: true, partial: false, sides: [] };
          }
          sent = action;
          return { id: "created" };
        },
      },
    }),
  });
  await panel.press({ text: "新聊天" });
  await panel.type({ label: "消息" }, "Hello");
  await panel.press({ text: "发送" });
  if (sent?.kind !== "create") throw Error("expected create");
  assert.ok(/^[0-9a-f-]{36}$/.test(sent.request));
  assert.deepEqual(sent, { kind: "create", project: null, text: "Hello", request: sent.request });
  assert.deepEqual(opened, ["created"]);
  assert.deepEqual(panel.errors, []);
});
test("read-only panel offers no send actions", async () => {
  panel = await mount(ui, {
    host: mockHost({ requests: { desktop: { ...data, enabled: false } } }),
  });
  assert.equal(panel.find({ text: "新聊天" }), null);
  assert.equal(panel.find({ text: "发送" }), null);
});
test("connection diagnostics do not open conversations", async () => {
  const requests: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          requests.push(action);
          return { diagnostic: "noListener" };
        },
      },
    }),
  });
  await panel.press({ text: "重新检查" });
  assert.ok(panel.find({ text: /19643 端口没有响应/ }));
  assert.deepEqual(requests, [{ kind: "list" }, { kind: "list" }]);
  assert.deepEqual(panel.errors, []);
});
test("pinned side chat and waiting state keep their own target and usage", async () => {
  const threads = [
    { id: "side", title: "/btw · Sample", active: true, state: "waiting", pinned: true },
    { ...data.threads[0], recent: true },
  ];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          if (action.kind === "list") return { ...data, threads };
          if (action.kind !== "read") throw Error("unexpected action");
          assert.deepEqual(action, { kind: "read", id: "side", visit: action.visit });
          return {
            active: true,
            state: "waiting",
            enabled: true,
            sides: [],
            messages: [],
            partial: false,
            usage: {
              model: "demo",
              used: 80,
              limit: 100,
              spent: 340,
              input: null,
              output: null,
              cached: null,
              reasoning: null,
            },
          };
        },
      },
    }),
  });
  await panel.select({ label: "范围" }, "recent");
  assert.equal(panel.find({ testId: "side" }), null);
  await panel.select({ label: "范围" }, "pinned");
  assert.equal(panel.find({ testId: "t" }), null);
  await panel.press({ testId: "side" });
  assert.ok(panel.find({ label: "上下文剩余 20%" }));
  assert.ok(panel.find({ text: /等待回答/ }));
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});

test("Skydive requires explicit opt-in, independent of conversation access", async () => {
  const calls: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      settings: { allowSend: true },
      requests: {
        desktop: (action) => {
          if (action.kind === "list") return { diagnostic: "stopped" };
          calls.push(action);
          return { skydive: "disconnected" };
        },
      },
    }),
  });
  assert.equal(panel.find({ text: "Skydive" }), null);
  await settings.set("allowSkydive", "true");
  await panel.settled();
  assert.equal(panel.find({ text: "Skydive" }), null);
  await settings.set("allowSkydive", true);
  await panel.settled();
  assert.equal(calls.length, 0);
  await panel.press({ text: "Skydive" });
  await settings.set("allowSkydive", false);
  await panel.settled();
  assert.ok(panel.find({ text: "启动并连接" }));
  assert.equal(panel.find({ text: "连接助手" }), null);
  assert.equal(panel.find({ text: "Skydive" }), null);
  assert.deepEqual(calls, [{ kind: "skydive", command: { op: "status" } }]);
  assert.deepEqual(panel.refusals, []);
});

async function mountSkydive(...responses: (string | { error: string } | Error)[]) {
  const calls: SkydiveCommand[] = [];
  panel = await mount(ui, {
    host: mockHost({
      settings: { allowSkydive: true, allowSend: false },
      requests: {
        desktop: (action) => {
          if (action.kind === "list") return { diagnostic: "stopped" };
          assert.equal(action.kind, "skydive");
          calls.push(action.command);
          const next = responses.shift();
          if (next instanceof Error) throw next;
          assert.ok(next);
          return typeof next === "string" ? { skydive: next } : next;
        },
      },
    }),
  });
  assert.equal(calls.length, 0);
  await panel.press({ text: "Skydive" });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { op: "status" });
  return { screen: panel, calls };
}

test("only Connect requests elevation, including after refusal and closing the helper", async () => {
  const { screen, calls } = await mountSkydive(
    "disconnected",
    "declined",
    "closed",
    "listening",
    "ready",
    "disconnected",
  );
  assert.ok(screen.find({ text: /Windows 管理员授权/ }));
  assert.ok(screen.find({ text: /共享屏幕/ }));
  await screen.press({ text: "连接助手" });
  assert.ok(screen.find({ text: /已取消 Windows 授权/ }));
  await screen.press({ text: "连接助手" });
  await screen.press({ text: "打开浮窗并静音" });
  assert.equal(screen.find({ text: "发送到 Skydive" }), null);
  await screen.press({ text: "停止聆听" });
  assert.equal(screen.find({ text: "发送到 Skydive" })?.disabled, true);
  await screen.press({ text: "关闭助手" });
  assert.ok(screen.find({ text: "连接助手" }));
  assert.deepEqual(
    calls.map((c) => c.op),
    ["status", "connect", "connect", "open", "mute", "disable"],
  );
  const keys = calls.flatMap((c) => (c.op === "status" ? [] : [c.request]));
  assert.equal(keys.length, new Set(keys).size);
  for (const key of keys) assert.match(key, /^[A-Za-z0-9-]{8,100}$/);
  assert.deepEqual(screen.errors, []);
  assert.deepEqual(screen.warnings, []);
});

test("send only in ready state, stop the task directly, resume only an actual quota pause", async () => {
  const { screen, calls } = await mountSkydive(
    "ready",
    "running-sent",
    "paused",
    "running",
    "ready",
  );
  await screen.type({ label: "Skydive 任务" }, "  Example  ");
  await screen.press({ text: "发送到 Skydive" });
  assert.equal(screen.valueOf({ label: "Skydive 任务" }), "");
  const sent = calls[1];
  assert.ok(sent.op === "send");
  assert.equal(sent.text, "Example");
  await screen.type({ label: "Skydive 任务" }, "Next");
  assert.equal(screen.find({ text: "发送到 Skydive" }), null);
  assert.equal(screen.find({ text: "继续（使用额度）" }), null);
  await screen.press({ text: "刷新状态" });
  assert.ok(screen.find({ text: /继续将消耗额度/ }));
  await screen.press({ text: "继续（使用额度）" });
  assert.equal(screen.find({ text: "继续（使用额度）" }), null);
  await screen.press({ text: "停止任务" });
  assert.equal(screen.valueOf({ label: "Skydive 任务" }), "Next");
  assert.deepEqual(
    calls.map((c) => c.op),
    ["status", "send", "status", "continue", "stop"],
  );
  assert.deepEqual(screen.errors, []);
});

test("missing or ambiguous receipts retain the draft and block resubmission after refresh", async () => {
  const { screen, calls } = await mountSkydive(
    "ready",
    "check-draft",
    "ready",
    { error: "unconfirmed" },
    "ready",
    new Error("timeout"),
    "ready",
    "unknown",
    "ready",
  );
  await screen.type({ label: "Skydive 任务" }, "Keep this");
  for (let i = 1; i <= 4; i++) {
    await screen.press({ text: "发送到 Skydive" });
    assert.equal(screen.find({ text: "发送到 Skydive" }), null);
    await screen.press({ text: "返回会话" });
    await screen.press({ text: "Skydive" });
    assert.equal(screen.valueOf({ label: "Skydive 任务" }), "Keep this");
    assert.equal(screen.find({ text: "发送到 Skydive" })?.disabled, true);
    assert.equal(calls.filter((c) => c.op === "send").length, i);
    await screen.press({ text: "已核对浮窗" });
  }
  assert.deepEqual(screen.errors, []);
});

test("revocation invalidates late receipts and preserves the unconfirmed draft", async () => {
  let started!: () => void;
  let finish!: () => void;
  const inFlight = new Promise<void>((resolve) => (started = resolve));
  const receipt = new Promise<void>((resolve) => (finish = resolve));
  let sends = 0;
  panel = await mount(ui, {
    host: mockHost({
      settings: { allowSkydive: true },
      requests: {
        desktop: async (action) => {
          assert.equal(action.kind, "skydive");
          if (action.command.op === "status") return { skydive: "ready" };
          assert.equal(action.command.op, "send");
          sends++;
          started();
          await receipt;
          return { skydive: "running-sent" };
        },
      },
    }),
  });
  await panel.press({ text: "Skydive" });
  await panel.type({ label: "Skydive 任务" }, "In flight");
  const sending = panel.press({ text: "发送到 Skydive" });
  await inFlight;
  await settings.set("allowSkydive", false);
  finish();
  await sending;
  assert.equal(panel.find({ text: "Skydive" }), null);
  await settings.set("allowSkydive", true);
  await panel.settled();
  await panel.press({ text: "Skydive" });
  assert.equal(panel.valueOf({ label: "Skydive 任务" }), "In flight");
  assert.equal(panel.find({ text: "发送到 Skydive" })?.disabled, true);
  assert.equal(sends, 1);
  assert.deepEqual(panel.errors, []);
});

test("unsupported worker fails closed without exposing an elevation button", async () => {
  const { screen, calls } = await mountSkydive("unsupported");
  assert.ok(screen.find({ text: /无法验证/ }));
  assert.equal(screen.find({ text: "连接助手" }), null);
  assert.equal(screen.find({ label: "Skydive 任务" }), null);
  await screen.press({ text: "返回会话" });
  assert.deepEqual(calls, [{ op: "status" }]);
  assert.deepEqual(screen.errors, []);
});

test("ordinary and Skydive drafts stay isolated across navigation", async () => {
  const calls: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      settings: { allowSkydive: true, allowSend: true },
      requests: {
        desktop: (action) => {
          calls.push(action);
          return action.kind === "list" ? data : { skydive: "ready" };
        },
      },
    }),
  });
  await panel.press({ text: "新聊天" });
  await panel.type({ label: "消息" }, "Conversation");
  await panel.press({ text: "Skydive" });
  assert.equal(panel.valueOf({ label: "Skydive 任务" }), "");
  await panel.type({ label: "Skydive 任务" }, "Desktop");
  await panel.press({ text: "返回会话" });
  assert.equal(panel.valueOf({ label: "消息" }), "Conversation");
  await panel.press({ text: "Skydive" });
  assert.equal(panel.valueOf({ label: "Skydive 任务" }), "Desktop");
  assert.deepEqual(calls, [
    { kind: "list" },
    { kind: "skydive", command: { op: "status" } },
    { kind: "skydive", command: { op: "status" } },
  ]);
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});
test("ordinary mode explains why, and explicit reconnect restores the catalog", async () => {
  const actions: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (a: Action) => {
          actions.push(a);
          return a.kind === "connect" ? data : { diagnostic: "normal" };
        },
      },
    }),
  });
  assert.ok(panel.find({ text: /从系统托盘退出/ }));
  await panel.press({ text: "启动并连接" });
  assert.ok(panel.find({ testId: "t" }));
  assert.deepEqual(actions, [{ kind: "list" }, { kind: "connect" }]);
  assert.deepEqual(panel.errors, []);
});

test("a changed Desktop interface can recover through a read-only directory check", async () => {
  const actions: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (a: Action) => {
          actions.push(a);
          return actions.length === 1 ? { diagnostic: "incompatible" } : data;
        },
      },
    }),
  });
  assert.ok(panel.find({ text: /已检测到 Codex/ }));
  await panel.press({ text: "重新检查" });
  assert.ok(panel.find({ testId: "t" }));
  assert.deepEqual(actions, [{ kind: "list" }, { kind: "list" }]);
  assert.deepEqual(panel.errors, []);
});

test("selecting a permission opens confirmation, cancellation and typed slash commands never submit it", async () => {
  const calls: Action[] = [];
  const menu = {
    revision: "a".repeat(64),
    name: "Example",
    busy: false,
    pinned: false,
    attach: false,
    controls: [],
    permission: { current: "workspace", choices: ["read-only", "workspace", "full-access"] },
  };
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          calls.push(action);
          if (action.kind === "list") return data;
          if (action.kind === "read")
            return { enabled: true, active: false, partial: false, sides: [], messages: [] };
          if (action.kind === "configure") return { updated: true };
          return { menu, canManage: true };
        },
      },
    }),
  });
  await panel.press({ testId: "t" });
  await panel.type({ label: "消息" }, "/permissions full-access");
  await panel.press({ text: "发送" });
  assert.equal(panel.valueOf({ label: "消息" }), "/permissions full-access");
  await panel.press({ text: "会话设置" });
  await panel.select({ label: "权限" }, "full-access");
  assert.ok(panel.find({ text: /无需逐次询问/ }));
  await panel.press({ text: "取消" });
  assert.equal(calls.filter((c) => c.kind === "configure" || c.kind === "send").length, 0);
  await panel.select({ label: "权限" }, "read-only");
  await panel.press({ text: "确认更改" });
  assert.deepEqual(
    calls.filter((c) => c.kind === "configure"),
    [
      {
        kind: "configure",
        id: "t",
        revision: menu.revision,
        option: "permission",
        value: "read-only",
        confirmed: true,
      },
    ],
  );
  assert.equal(panel.valueOf({ label: "消息" }), "/permissions full-access");
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});

test("an in-progress chat permits only explicit permission changes when the live menu allows them", async () => {
  const calls: Action[] = [];
  const menu = {
    revision: "b".repeat(64),
    name: "Example",
    busy: true,
    pinned: false,
    attach: false,
    controls: [],
    permission: {
      current: "workspace",
      choices: ["read-only", "workspace"],
      active: true,
      busy: false,
    },
  };
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          calls.push(action);
          if (action.kind === "list") return data;
          if (action.kind === "read")
            return { enabled: true, active: true, partial: false, sides: [], messages: [] };
          if (action.kind === "configure") return { updated: true };
          return { menu, canManage: true };
        },
      },
    }),
  });
  await panel.press({ testId: "t" });
  await panel.press({ text: "会话设置" });
  assert.equal(panel.find({ label: "权限" })?.disabled, false);
  assert.ok(panel.find({ text: /审查方式/ }));
  await panel.select({ label: "权限" }, "read-only");
  assert.equal(calls.filter((c) => c.kind === "configure").length, 0);
  await panel.press({ text: "确认更改" });
  assert.deepEqual(
    calls.filter((c) => c.kind === "configure"),
    [
      {
        kind: "configure",
        id: "t",
        revision: menu.revision,
        option: "permission",
        value: "read-only",
        confirmed: true,
      },
    ],
  );
  menu.permission.busy = true;
  await panel.press({ text: "会话设置" });
  assert.equal(panel.find({ label: "权限" })?.disabled, true);
  assert.deepEqual(panel.errors, []);
});

// Replay only synthetic panel messages; no attached Desktop is needed.
test("live replies stay on their own turn, stop on hide and recheck after a return", async () => {
  const pending: Array<(value: { live: "closed" }) => void> = [];
  const calls: Action[] = [];
  let token = 0;
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (a: Action) => {
          calls.push(a);
          if (a.kind === "list") return data;
          if (a.kind === "follow")
            return new Promise<{ live: "closed" }>((done) => pending.push(done));
          if (a.kind === "leave") {
            pending.shift()?.({ live: "closed" });
            return { live: "closed" as const };
          }
          if (a.kind === "read") token++;
          return {
            token: "w" + token,
            latestTurnId: "turn",
            active: true,
            enabled: true,
            sides: [],
            partial: false,
            messages: [{ user: false, turnId: "turn", id: "a", text: "pre" }],
          };
        },
      },
    }),
  });
  // The test kit's settled() awaits *all* host calls. A real follow stays pending
  // until a leave or identity change; finish that lifecycle before awaiting the press.
  const uiPanel = panel;
  const work: Promise<void>[] = [];
  async function until(condition: () => boolean) {
    for (let i = 0; i < 200 && !condition(); i++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(condition());
  }
  const frame = (token: string, text: string, turnId = "turn") => {
    work.push(uiPanel.post("desktop.changed", { token, streams: [{ turnId, itemId: "a", text }] }));
  };
  try {
    work.push(panel.press({ testId: "t" }));
    await until(() => pending.length === 1);
    frame("w1", "prefix");
    await until(() => JSON.stringify(uiPanel.tree()).includes("prefix"));
    assert.ok(panel.find({ text: "实时更新" }));
    frame("w1", "pre-from-another-turn", "other");
    assert.deepEqual(
      calls.map((a) => a.kind),
      ["list", "read", "follow"],
    );
    work.push(panel.post("desktop.changed", { token: "w1", dirty: true }));
    await until(() => calls.some((a) => a.kind === "refresh"));
    assert.ok(!JSON.stringify(panel.tree()).includes("pre-from-another-turn"));
    work.push(panel.setVisible(false));
    await until(() => pending.length === 0);
    await Promise.all(work);
    assert.equal(calls.filter((a) => a.kind === "leave").length, 1);
    work.push(panel.setVisible(true));
    await until(() => pending.length === 1);
    assert.equal(token, 2);
    frame("w1", "pre-revoked");
    frame("w2", "present");
    await until(() => JSON.stringify(uiPanel.tree()).includes("present"));
    assert.ok(!JSON.stringify(panel.tree()).includes("pre-revoked"));
    work.push(panel.post("desktop.changed", { token: "w2", revoked: true }));
    await until(() => pending.length === 0);
    await Promise.all(work);
    assert.ok(!JSON.stringify(panel.tree()).includes("present"));
    assert.ok(panel.find({ text: /访问权限有变化/ }));
    assert.deepEqual(panel.errors, []);
    assert.deepEqual(panel.warnings, []);
  } finally {
    for (const resolve of pending.splice(0)) resolve({ live: "closed" });
    await Promise.allSettled(work);
  }
});

test("an unknown submission survives a refresh until the same receipt, even after retyping", async () => {
  let request = "",
    reads = 0,
    sends = 0;
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop(a: Action) {
          if (a.kind === "list") return data;
          if (a.kind === "send") {
            sends++;
            request = a.request;
            return { error: "unconfirmed" };
          }
          if (a.kind !== "read") throw Error("unexpected write");
          reads++;
          return {
            messages: [],
            active: false,
            enabled: true,
            sides: [],
            partial: false,
            ...(request
              ? {
                  receipt: {
                    request: reads === 2 ? "other" : request,
                    state: "completed" as const,
                  },
                }
              : {}),
          };
        },
      },
    }),
  });
  await panel.press({ testId: "t" });
  await panel.type({ label: "消息" }, "first");
  await panel.press({ text: "发送" });
  await panel.press({ text: "刷新" });
  assert.ok(panel.find({ text: "我已在官方应用核对" }));
  assert.equal(panel.valueOf({ label: "消息" }), "first");
  await panel.type({ label: "消息" }, "next", { replace: true });
  await panel.type({ label: "消息" }, "first", { replace: true });
  await panel.press({ text: "刷新" });
  assert.equal(panel.find({ text: "我已在官方应用核对" }), null);
  assert.equal(panel.valueOf({ label: "消息" }), "first");
  assert.equal(sends, 1);
  assert.deepEqual(panel.errors, []);
});

test("native cursor paging is explicit, retains the latest page and avoids marking it read", async () => {
  const calls: Action[] = [];
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop(a: Action) {
          calls.push(a);
          if (a.kind === "list")
            return { ...data, threads: [{ ...data.threads[0]!, unread: true }] };
          if (a.kind === "read")
            return {
              messages: [{ user: true, text: "latest" }],
              unread: true,
              active: false,
              before: "older",
              enabled: false,
              partial: false,
              sides: [],
            };
          if (a.kind !== "older" || a.before !== "older") throw Error("unexpected action");
          return {
            messages: [{ user: true, text: "first" }],
            active: false,
            enabled: false,
            partial: false,
            sides: [],
          };
        },
      },
    }),
  });
  await panel.select({ label: "范围" }, "unread");
  await panel.press({ testId: "t" });
  assert.deepEqual(
    calls.map((a) => a.kind),
    ["list", "read"],
  );
  assert.ok(panel.find({ text: "latest" }));
  await panel.press({ text: "更早的消息" });
  assert.ok(panel.find({ text: "first" }));
  await panel.press({ text: "返回最新" });
  assert.ok(panel.find({ text: "latest" }));
  assert.deepEqual(
    calls.map((a) => a.kind),
    ["list", "read", "older"],
  );
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});
