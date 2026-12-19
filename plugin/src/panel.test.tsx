import { afterEach, assert, mockHost, mount, test, type TestPanel } from "orca/testing";
import * as ui from "./panel";
import type { Action } from "./protocol";
let panel: TestPanel | undefined;
afterEach(() => panel?.unmount());
const data = {
  enabled: true,
  projects: [{ id: "a", name: "Alpha" }],
  threads: [{ id: "t", title: "Question", group: "a", project: "Alpha" }],
};
test("read on demand, preserve unsent draft on refusal", async () => {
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
  assert.equal(calls.length, 0);
  await panel.press({ text: "读取会话目录" });
  assert.equal(calls.length, 1);
  await panel.press({ testId: "t" });
  assert.ok(panel.find({ text: "Fixture answer" }));
  await panel.type({ label: "消息" }, "Keep me");
  await panel.press({ text: "发送" });
  assert.equal(panel.valueOf({ label: "消息" }), "Keep me");
  assert.deepEqual(calls.at(-1), { kind: "send", id: "t", text: "Keep me" });
  assert.deepEqual(panel.errors, []);
  assert.deepEqual(panel.warnings, []);
});
test("no project is selected implicitly", async () => {
  let sent: Action | undefined;
  panel = await mount(ui, {
    host: mockHost({
      requests: {
        desktop: (action: Action) => {
          if (action.kind === "list") return data;
          sent = action;
          return { id: "created" };
        },
      },
    }),
  });
  await panel.press({ text: "读取会话目录" });
  await panel.press({ text: "新聊天" });
  await panel.type({ label: "消息" }, "Hello");
  await panel.press({ text: "发送" });
  assert.deepEqual(sent, { kind: "create", project: null, text: "Hello" });
  assert.deepEqual(panel.errors, []);
});
test("read-only panel offers no send actions", async () => {
  panel = await mount(ui, {
    host: mockHost({ requests: { desktop: { ...data, enabled: false } } }),
  });
  await panel.press({ text: "读取会话目录" });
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
  await panel.press({ text: "检查连接" });
  assert.ok(panel.find({ text: /19643 端口没有响应/ }));
  assert.deepEqual(requests, [{ kind: "diagnose" }]);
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
          assert.deepEqual(action, { kind: "read", id: "side" });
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
  await panel.press({ text: "读取会话目录" });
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
