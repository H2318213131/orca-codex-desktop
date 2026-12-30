import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { desktopCatalog } from "../provider/bridge/catalog.ts";
import { invokeDesktop } from "../provider/bridge/page.ts";
import { desktopReader } from "../provider/bridge/reader.ts";
import { directory } from "../provider/bridge/threads.ts";
import { desktopWatcher } from "../provider/bridge/watch.ts";
import { register } from "../plugin/worker/main.mjs";

const invoke = Function("return (" + invokeDesktop + ")")();

// Exercise the actual SQLite snapshot, page adapter and reader with no local Desktop listener.
async function fixture(t, count = 1) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "desktop-reader-")));
  t.after(() => rm(home, { force: true, recursive: true }));
  await mkdir(join(home, "sqlite"));
  const path = join(home, "sqlite", "codex.db");
  const db = new DatabaseSync(path);
  const roots = Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    cwd: home,
    name: "Root " + i,
    source: "cli",
    status: { type: "idle" },
    updatedAt: 1,
  }));
  try {
    db.exec(`CREATE TABLE local_thread_catalog (
      thread_id TEXT, cwd TEXT, display_title TEXT, project_id TEXT, host_id TEXT,
      missing_candidate INTEGER, source_created_at INTEGER, source_recency_at INTEGER
    ); BEGIN`);
    const insert = db.prepare(
      "INSERT INTO local_thread_catalog VALUES (?,?,?,'project','local',0,1,1)",
    );
    for (const row of roots) insert.run(row.id, row.cwd, row.name);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
  const state = {
    roots,
    home,
    path,
    account: "synthetic-account",
    user: "synthetic-user",
    calls: [],
    conversations: [],
    tabs: [],
    items: [],
    loaded: new Map(),
    rows: new Map(roots.map((row) => [row.id, row])),
    hidden: new Set(),
    readStates: {},
    turns: new Map(),
    live: new Map(),
    questions: new Map(),
    lifetime: new AbortController(),
    listeners: new Set(),
    cursors: [],
    closed: 0,
    connected: 0,
    requests(method) {
      return this.calls.filter((c) => c.method === method).map((c) => c.args);
    },
    side(name, parent = roots[0].id) {
      const row = {
        ...roots[0],
        id: randomUUID(),
        name,
        attachedToThreadId: parent,
        forkedFromId: parent,
        threadSource: "user",
      };
      this.rows.set(row.id, row);
      return row;
    },
  };
  const bridge = {
    managerId: "tR6j",
    scope: {
      get: (key, args) => (key === "questions" ? state.questions.get(args.threadId) : state[key]),
    },
    runtime: {
      c: {
        tIwb: {
          exports: {
            chatGptAuthenticatedAccountId$: "account",
            chatGptAuthenticatedUserId$: "user",
          },
        },
        J3me: {
          exports: {
            appServices: {
              projects: {
                removeLocal() {
                  assert.fail("mutation");
                },
              },
            },
          },
        },
        Iyi6: { exports: { S: "tabs" } },
        qFGj: { exports: { hO: "questions" } },
        QyeS: { exports: { V: (_, key) => state.questions.get(key.threadId) } },
      },
    },
    queries: {
      getQueryState: (keys) =>
        keys[2].includes("local-projects")
          ? {
              status: "success",
              data: { value: { project: { name: "Fixture", rootPaths: [home] } } },
            }
          : undefined,
      getQueryData: () => null,
    },
    client: {
      subscribe({ listener }) {
        state.listeners.add(listener);
        return { [Symbol.dispose]: () => state.listeners.delete(listener) };
      },
      getConversation(id) {
        state.conversations.push(id);
        return state.live.get(id);
      },
      async sendRequest(method, args) {
        state.calls.push({ method, args });
        await state.before?.(method, args);
        switch (method) {
          case "thread/list": {
            const ids = args.includedThreadIds ?? [...state.rows.keys()];
            const data = ids
              .filter((id) => !state.hidden.has(id))
              .map((id) => state.rows.get(id))
              .filter((row) => row && row.attachedToThreadId === args.attachedToThreadId);
            return { data, readStates: state.readStates };
          }
          case "thread/read":
            return {
              thread: state.rows.get(args.threadId),
              readState: state.readStates[args.threadId],
            };
          case "thread/turns/list":
            return { data: [state.turns.get(args.threadId)].filter(Boolean) };
          case "thread/loaded/list":
            return state.loaded.get(args.cursor) ?? { data: [] };
          case "thread/items/list": {
            const start = args.cursor ? Number(args.cursor.slice(5)) : 0;
            const end = start + args.limit;
            return {
              data: state.items.slice(start, end),
              nextCursor: end < state.items.length ? "page:" + end : null,
            };
          }
          default:
            assert.fail("unexpected " + method);
        }
      },
    },
  };
  const reader = desktopReader({
    home,
    async connect() {
      state.connected++;
      return {
        call: (method, args) => invoke(bridge, method, args),
        watch: desktopWatcher(async (cursor) => {
          state.cursors.push(cursor);
          state.nextCursor?.resolve();
          await state.beforeWatch?.(cursor);
          return invoke(bridge, "watch", cursor);
        }),
        retired: state.lifetime.signal,
        close: () => state.closed++,
      };
    },
  });
  t.after(() => {
    assert.equal(state.connected, state.closed);
    assert.equal(state.listeners.size, 0);
    assert(
      state.requests("thread/list").every((p) => p.currentAccountOnly && p.archived === false),
    );
    assert(state.requests("thread/read").every((p) => p.includeTurns === false));
    assert(
      state.calls.every(({ method }) =>
        [
          "thread/list",
          "thread/read",
          "thread/items/list",
          "thread/turns/list",
          "thread/loaded/list",
        ].includes(method),
      ),
    );
  });
  return Object.assign(state, reader);
}

async function observing(f) {
  const { id } = f.roots[0];
  const turnId = randomUUID();
  const controller = new AbortController();
  const frames = [];
  const ready = Promise.withResolvers();
  let closed;
  try {
    await f.read(id, {
      signal: controller.signal,
      async onVerified(_scope, observe) {
        closed = observe(controller.signal, (change) => {
          frames.push(change);
          ready.resolve();
        });
        await Promise.race([ready.promise, closed]);
      },
    });
  } catch (error) {
    controller.abort();
    await closed;
    throw error;
  }
  async function emit(method, params = {}) {
    f.nextCursor = Promise.withResolvers();
    for (const listener of f.listeners)
      listener({ method, params: { threadId: id, turnId, ...params } });
    await Promise.race([f.nextCursor.promise, closed]);
  }
  return { controller, frames, closed, emit, turnId };
}

test(
  "the real Worker hands the first verified page to its own live Desktop cursor",
  { timeout: 10000 },
  async (t) => {
    const f = await fixture(t);
    const thread = f.roots[0],
      id = thread.id,
      turnId = randomUUID();
    thread.status = { type: "active" };
    f.turns.set(id, { id: turnId, status: "inProgress" });
    f.items = history(turnId, 75);
    const received = [];
    let next, handler;
    const stop = register(
      {
        settings: { get: async () => false },
        panels: {
          handle(_name, run) {
            handler = run;
          },
          post(name, data, options) {
            received.push({ name, data, panel: options.panel });
            next?.resolve(data);
          },
        },
      },
      async () => f,
    );
    const life = new AbortController();
    const call = (kind, args = {}) =>
      handler({ kind, ...args }, { panel: { id: "local" }, signal: life.signal });
    const emit = async (method, params) => {
      next = Promise.withResolvers();
      for (const notify of f.listeners)
        notify({ method, params: { threadId: id, turnId, ...params } });
      return next.promise;
    };
    try {
      assert.equal((await call("list")).threads.length, 1);
      assert.equal(f.requests("thread/items/list").length, 0);
      f.before = (method) => {
        if (method === "thread/items/list") assert.equal(f.listeners.size, 1);
      };
      const page = await call("read", { id, visit: 1 });
      assert(page.token && page.before);
      assert.equal(page.messages.length, 40);
      assert(!("verifiedCwd" in page || "readingScope" in page));
      const token = page.token;
      const following = call("follow", { id, token });
      const opened = await emit("item/started", {
        item: { id: "x", type: "agentMessage", text: "前缀" },
      });
      assert.equal(opened.dirty, true);
      const delta = await emit("item/agentMessage/delta", { itemId: "x", delta: "，后续" });
      assert.equal(delta.dirty, false);
      assert.equal(delta.streams[0].text, "前缀，后续");
      assert(received.every((e) => e.panel === "local" && e.data.token === token));
      assert.equal(f.requests("thread/items/list").length, 1);
      const older = await call("older", { id, token, before: page.before });
      assert.deepEqual(
        [...older.messages, ...page.messages].map((m) => Number(m.id)),
        Array.from({ length: 75 }, (_, i) => i + 1),
      );
      assert.equal(f.listeners.size, 1);
      f.user = "changed";
      const lost = await emit("item/agentMessage/delta", { itemId: "x", delta: "unavailable" });
      assert.deepEqual(lost, { token, revoked: true });
      assert.equal((await following).live, "identity");
      assert.equal(f.listeners.size, 0);
      assert.equal(f.requests("thread/items/list").length, 2);
    } finally {
      life.abort();
      stop();
      await setImmediate();
    }
  },
);

test(
  "a live reader rechecks text on its own lease without rereading history",
  { timeout: 5000 },
  async (t) => {
    const f = await fixture(t);
    const { controller, frames, closed, emit, turnId } = await observing(f);
    try {
      assert.equal(f.connected, 2);
      assert.equal(f.closed, 1);
      assert.deepEqual(frames, [{ kind: "ready" }]);
      const baseline = f.calls.length;
      await emit("thread/status/changed");
      assert.deepEqual(frames.at(-1), { kind: "change" });
      assert.equal(f.calls.length, baseline);
      await emit("item/started", { item: { id: "a", type: "agentMessage", text: "start" } });
      assert.deepEqual(frames.at(-1).streams, [{ turnId, itemId: "a", text: "start" }]);
      assert.deepEqual(
        f.calls.slice(baseline).map((r) => r.method),
        ["thread/list", "thread/read"],
      );
      const afterText = f.calls.length;
      await emit("thread/queue/changed");
      assert.equal(f.calls.length, afterText);
      assert.equal(frames.length, 3);
      f.before = () => {
        throw Error("temporary");
      };
      await emit("item/agentMessage/delta", { itemId: "a", delta: "..." });
      assert.deepEqual(frames.at(-1), { kind: "change" });
      f.before = undefined;
      await emit("item/agentMessage/delta", { itemId: "a", delta: "next" });
      assert.equal(frames.at(-1).streams[0].text, "start...next");
      f.before = (method) => {
        if (method === "thread/read") f.user = "another-account";
      };
      await emit("item/agentMessage/delta", { itemId: "a", delta: "private" });
      assert.equal(await closed, "identity");
      assert.equal(frames.length, 5);
      assert.equal(f.requests("thread/items/list").length, 1);
    } finally {
      controller.abort();
      await closed;
    }
  },
);

test(
  "a late registration cannot authorize a new account or a replacement peer",
  { timeout: 5000 },
  async (t) => {
    for (const reason of ["identity", "disconnected"]) {
      const f = await fixture(t);
      const controller = new AbortController();
      if (reason === "identity")
        f.beforeWatch = () => {
          f.user = "switched";
        };
      await assert.rejects(
        f.read(f.roots[0].id, {
          signal: controller.signal,
          async onVerified(_scope, observe) {
            if (reason === "disconnected") f.lifetime = new AbortController();
            const result = await observe(controller.signal, () => assert.fail("late registration"));
            assert.equal(result, reason);
            controller.abort();
          },
        }),
        { name: "AbortError" },
      );
      assert.equal(f.requests("thread/items/list").length, 0);
      assert.equal(f.cursors.length, reason === "identity" ? 2 : 0);
    }
  },
);

test(
  "a moving path or cancellation during metadata checks cannot publish a queued frame",
  { timeout: 5000 },
  async (t) => {
    for (const moved of [true, false]) {
      const f = await fixture(t);
      const { controller, frames, closed, emit } = await observing(f);
      try {
        if (moved) {
          f.roots[0].cwd = join(f.home, "other");
          const db = new DatabaseSync(f.path);
          try {
            db.prepare("UPDATE local_thread_catalog SET cwd=?").run(f.roots[0].cwd);
          } finally {
            db.close();
          }
        } else {
          const count = f.cursors.length;
          f.before = async () => {
            await setImmediate();
            assert.equal(f.cursors.length, count);
            controller.abort();
          };
        }
        await emit("item/started", { item: { type: "agentMessage", id: "a", text: "private" } });
        assert.equal(await closed, moved ? "identity" : "closed");
        assert.deepEqual(frames, [{ kind: "ready" }]);
        assert.equal(f.requests("thread/items/list").length, 1);
      } finally {
        controller.abort();
        await closed;
      }
    }
  },
);

function history(turnId, length) {
  return Array.from({ length }, (_, i) => ({
    turnId,
    item: { id: String(length - i), type: "agentMessage", text: "Response " + (length - i) },
  }));
}

test("ordinary loaded chats need no per-thread calls, and only four account batches run at once", async (t) => {
  const f = await fixture(t, 327);
  const [hidden, wrong, agent, archived, valid] = f.roots;
  f.hidden.add(hidden.id);
  wrong.cwd = join(f.home, "other");
  agent.parentThreadId = valid.id;
  archived.archived = true;
  f.loaded.set(null, { data: f.roots.map((r) => r.id) });
  f.readStates[valid.id] = { revision: randomUUID(), firstUnread: { type: "turn" } };
  let running = 0,
    peak = 0;
  f.before = async (method) => {
    if (method !== "thread/list") return;
    peak = Math.max(peak, ++running);
    await setImmediate();
    running--;
  };
  const result = await f.catalog("5");
  assert.equal(peak, 4);
  assert.equal(result.projects[0].name, "Fixture");
  assert(result.projects[0].revision);
  assert.match(result.readingScope, /^[0-9a-f]{64}$/);
  assert.equal(result.threads.length, 323);
  assert.equal(result.threads.filter((row) => row.recent).length, 5);
  assert.equal(result.threads.find((row) => row.id === valid.id).unread, true);
  assert.deepEqual(
    f.requests("thread/list").map((p) => p.includedThreadIds.length),
    [80, 80, 80, 80, 7],
  );
  assert.equal(f.calls.length, 6);
  assert.deepEqual(f.conversations, []);
});

test("old pending, resumed, permission and completed states use the native turn, never a history scan", async (t) => {
  const f = await fixture(t, 5);
  const [old, resumed, permission, done, untouched] = f.roots;
  const question = {
    type: "agentMessage",
    delivery: "async",
    id: "ask",
    questions: [{ title: "Private" }],
  };
  const turnId = randomUUID();
  f.turns.set(old.id, { id: turnId, status: "completed" });
  f.questions.set(old.id, {
    latestTurnStatus: "completed",
    latestTurnId: turnId,
    unansweredAsyncQuestions: {
      status: "completed",
      turnId,
      questionIds: [JSON.stringify(["request_user_input_async", "ask", 0])],
    },
  });
  resumed.status = { type: "active", activeFlags: [] };
  permission.status = { type: "active", activeFlags: ["waitingOnUserInput", "waitingOnApproval"] };
  for (const row of [resumed, permission]) {
    f.turns.set(row.id, { id: turnId, status: "inProgress", items: [question] });
    f.live.set(row.id, {
      turnHistory: {
        entitiesByKey: {
          turn: { turnId, items: [question, { type: "agentMessage", id: "later" }] },
        },
      },
    });
  }
  done.updatedAt = Date.now() / 1000;
  f.turns.set(done.id, { id: turnId, status: "completed" });
  const { threads, readingScope } = await f.catalog();
  const state = (row) => threads.find((t) => t.id === row.id).state;
  assert.deepEqual(f.roots.map(state), ["waiting", "waiting", "permission", "done", "idle"]);
  assert.equal(f.requests("thread/turns/list").length, 4);
  assert(!f.conversations.includes(untouched.id));
  assert(!f.requests("thread/items/list").length);
  assert(!JSON.stringify(threads).includes("Private"));
  assert.equal((await f.read(resumed.id, { readingScope })).state, "working");
  assert.equal((await f.read(permission.id, { readingScope })).state, "permission");
  f.questions.get(old.id).unansweredAsyncQuestions = null;
  assert.equal((await f.catalog()).threads.find((t) => t.id === old.id).state, "idle");
});

test("opening, refresh and native older pages preserve all text and keep the watch ahead of history", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0],
    turnId = randomUUID();
  f.readStates[id] = { revision: randomUUID(), firstUnread: null };
  f.items = history(turnId, 100);
  const long = '正文"\n'.repeat(5000);
  f.items[21].item.text = long;
  let watches = 0;
  const onVerified = async (scope) => {
    assert.match(scope, /^[0-9a-f]{64}$/);
    assert.equal(f.requests("thread/items/list").length, 0);
    assert.equal(f.requests("thread/read").length, 1);
    await setImmediate();
    watches++;
  };
  const first = await f.read(id, { onVerified });
  assert.equal(first.unread, false);
  assert.equal(first.nextCursor, "page:40");
  assert.equal(first.messages.length, 40);
  assert.equal(first.messages[18].text, long);
  assert.equal(first.messages[18].turnId, turnId);
  assert.equal(first.partial, false);
  assert.equal(f.requests("thread/items/list").length, 1);
  const options = { readingScope: first.readingScope, onVerified };
  assert.equal(first.verifiedCwd, directory(f.home));
  const older = await f.read(id, { ...options, cursor: first.nextCursor });
  assert.equal("verifiedCwd" in older, false);
  assert.equal(older.nextCursor, undefined);
  assert.deepEqual(
    [...older.messages, ...first.messages].map((m) => +m.id),
    Array.from({ length: 100 }, (_, i) => i + 1),
  );
  const refreshed = await f.read(id, { ...options, refresh: true });
  assert.equal("verifiedCwd" in refreshed, false);
  assert.equal(refreshed.messages.length, 40);
  assert.equal(watches, 1);
  assert.deepEqual(f.requests("thread/items/list"), [
    { threadId: id, sortDirection: "desc", limit: 40 },
    { threadId: id, sortDirection: "desc", limit: 60, cursor: "page:40" },
    { threadId: id, sortDirection: "desc", limit: 40 },
  ]);
  assert.equal(f.requests("thread/turns/list").length, 2);
  assert.equal(f.requests("thread/list").filter((p) => p.attachedToThreadId).length, 1);
  assert.equal(f.requests("thread/read").length, 6);
});

test("pending reads cover the 50th item and attribute terminal receipts only to their own turn", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0],
    turnId = randomUUID(),
    clientId = randomUUID(),
    old = randomUUID();
  f.items = history(turnId, 65);
  f.items[49].item = { type: "userMessage", id: "receipt", clientId, content: [] };
  const incomplete = randomUUID();
  f.items[51].item = { type: "userMessage", clientId: incomplete, content: [] };
  f.items[52] = { item: { type: "userMessage", id: "no-turn", clientId: incomplete, content: [] } };
  f.items[50] = {
    turnId: randomUUID(),
    item: {
      type: "userMessage",
      id: "other",
      clientId: old,
      content: [{ type: "image", url: "private bytes" }],
    },
  };
  for (const status of ["completed", "failed", "interrupted", "inProgress"]) {
    f.roots[0].status = { type: status === "inProgress" ? "active" : "idle" };
    f.turns.set(id, { id: turnId, status });
    const result = await f.read(id, { pending: true, refresh: true });
    assert.equal(result.latestTurnId, turnId);
    assert.equal(result.nextCursor, "page:60");
    assert.equal(result.deliveries[clientId], status === "inProgress" ? "received" : status);
    assert.equal(result.deliveries[old], "received");
    assert.equal(result.deliveries[incomplete], undefined);
    assert.equal(result.messages.find((m) => m.id === "other").text, "[附件]");
    assert(!JSON.stringify(result).includes("private bytes"));
  }
  f.turns.set(id, { id: turnId, status: "completed" });
  assert.equal((await f.read(id)).latestTurnId, undefined);
  f.roots[0].status = { type: "idle" };
  f.turns.set(id, { id: "bad", status: "completed" });
  assert.equal((await f.read(id)).latestTurnId, undefined);
});

test("restricted or shared roots cannot grant access to their bodies or registered sides", async (t) => {
  const f = await fixture(t);
  const root = f.roots[0];
  const child = f.side("child");
  const first = await f.read(root.id);
  assert.equal(first.sides[0].id, child.id);
  f.calls.length = 0;
  for (root.threadAccess of ["restricted", "shared"]) {
    assert.deepEqual((await f.catalog()).threads, []);
    await assert.rejects(f.read(root.id), { code: "forbidden" });
    await assert.rejects(f.read(child.id), { code: "forbidden" });
  }
  root.threadAccess = undefined;
  f.before = (method) => {
    if (method === "thread/read") root.access = "restricted";
  };
  await assert.rejects(f.read(root.id), { code: "forbidden" });
  assert.equal(f.requests("thread/items/list").length, 0);
  root.access = undefined;
  f.before = (method) => {
    if (method === "thread/items/list") root.threadAccess = "shared";
  };
  await assert.rejects(f.read(root.id), { code: "forbidden" });
  assert.equal(f.requests("thread/items/list").length, 1);
});

test("side discovery uses paginated metadata and a verified attachment, never root bodies", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  const prior = f.side("Previously seen");
  const first = await f.read(id);
  assert.deepEqual(first.sides, [{ id: prior.id, title: prior.name }]);
  f.calls.length = 0;
  f.conversations.length = 0;
  const pin = f.side("Pin"),
    loaded = f.side("Loaded"),
    hidden = f.side("Hidden"),
    wrong = f.side("Moved");
  const misplaced = f.side("Unknown parent", randomUUID());
  wrong.cwd = join(f.home, "other");
  f.hidden.add(hidden.id);
  f.tabs.push({
    hostId: "local",
    tabKind: "local-side-chat",
    tabId: "sidechat:" + pin.id,
    threadId: id,
    title: "Pinned",
  });
  f.loaded.set(null, { data: [id, pin.id, loaded.id], nextCursor: "more" });
  f.loaded.set("more", {
    data: [loaded.id, hidden.id, wrong.id, misplaced.id],
    nextCursor: "more",
  });
  f.turns.set(loaded.id, { id: randomUUID(), status: "completed" });
  const result = await f.catalog();
  const children = result.threads.filter((r) => r.id !== id);
  assert.deepEqual(
    children.map((r) => r.id),
    [pin.id, loaded.id, prior.id],
  );
  assert(children.every((r) => r.group === "project" && r.project === "Fixture"));
  assert.equal(children[0].title, "/btw · Pinned");
  assert.equal(children[1].state, "done");
  assert.deepEqual(f.requests("thread/loaded/list"), [
    { cursor: null, limit: 512 },
    { cursor: "more", limit: 509 },
  ]);
  assert.equal(f.requests("thread/read").filter((p) => p.threadId === id).length, 1);
  assert.equal(f.requests("thread/read").filter((p) => p.threadId === loaded.id).length, 1);
  assert(!f.requests("thread/items/list").length);
  assert(!f.conversations.length);
  f.calls.length = 0;
  const opened = await f.read(loaded.id, { readingScope: result.readingScope });
  assert.equal(opened.verifiedCwd, directory(f.home));
  assert.deepEqual(opened.sides, []);
  assert.deepEqual(
    f.requests("thread/items/list").map((p) => p.threadId),
    [loaded.id],
  );
  loaded.forkedFromId = randomUUID();
  await assert.rejects(f.read(loaded.id), { code: "forbidden" });
  loaded.forkedFromId = id;
  f.hidden.add(loaded.id);
  await assert.rejects(f.read(loaded.id), { code: "forbidden" });
  assert(!(await f.catalog()).threads.some((row) => row.id === loaded.id));
  assert.equal(f.requests("thread/items/list").length, 1);
});

test("a different reader takes precedence when the old thread disappears at either check", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  const { readingScope } = await f.catalog();
  const switched = (error) => error.code === "forbidden" && error.reason !== "unlisted";
  f.hidden.add(id);
  f.user = "other";
  await assert.rejects(f.read(id, { readingScope }), switched);
  assert.equal(f.requests("thread/items/list").length, 0);
  f.user = "synthetic-user";
  f.hidden.clear();
  f.before = (method) => {
    if (method === "thread/items/list") {
      f.user = "other";
      f.hidden.add(id);
    }
  };
  await assert.rejects(f.read(id, { readingScope }), switched);
  assert.equal(f.requests("thread/items/list").length, 1);
});

test("scope changes and explicit removal block publication while a transient failure stays retryable", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  f.items = history(randomUUID(), 42);
  const { readingScope } = await f.catalog();
  await assert.rejects(f.read(id, { readingScope: "b".repeat(64) }), { code: "forbidden" });
  assert(!f.requests("thread/items/list").length);
  f.before = (method) => {
    if (method === "thread/items/list") f.user = "switched";
  };
  await assert.rejects(f.read(id, { readingScope }), { code: "forbidden" });
  f.user = "synthetic-user";
  f.before = (method) => {
    if (method === "thread/items/list") f.hidden.add(id);
  };
  await assert.rejects(f.read(id, { readingScope }), { code: "forbidden", reason: "unlisted" });
  f.hidden.clear();
  f.before = (method) => {
    if (method === "thread/list") throw Error("transient");
  };
  await assert.rejects(f.read(id, { readingScope }), /transient/);
  f.before = undefined;
  f.user = undefined;
  await assert.rejects(f.read(id, { readingScope }), { code: "forbidden" });
  const legacy = await f.read(id, { onVerified: async () => assert.fail("unverified watch") });
  assert.equal(legacy.readingScope, undefined);
  assert.equal(legacy.nextCursor, undefined);
  assert.equal(legacy.partial, true);
  assert.equal(legacy.messages.length, 40);
  await assert.rejects(f.read(id, { cursor: "page:40" }), { code: "forbidden" });
  assert.equal(f.requests("thread/items/list").length, 3);
});

test("cancelling at authorization, inside an in-flight history read or during a list stops follow-ups", async (t) => {
  const f = await fixture(t, 405);
  const { id } = f.roots[0];
  const watch = new AbortController();
  await assert.rejects(
    f.read(id, { signal: watch.signal, onVerified: async () => watch.abort() }),
    { name: "AbortError" },
  );
  assert(!f.requests("thread/items/list").length);
  f.calls.length = 0;
  const controller = new AbortController();
  f.before = async (method) => {
    if (method === "thread/items/list") {
      await setImmediate();
      controller.abort();
    }
  };
  await assert.rejects(f.read(id, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(f.requests("thread/read").length, 1);
  assert.equal(f.requests("thread/items/list").length, 1);
  f.calls.length = 0;
  const list = new AbortController();
  f.before = async (method) => {
    if (method === "thread/list") {
      await setImmediate();
      list.abort();
    }
  };
  await assert.rejects(f.catalog(undefined, list.signal), { name: "AbortError" });
  assert.equal(f.requests("thread/list").length, 4);
  assert.equal(f.calls.length, 4);
  assert.equal(f.connected, f.closed);
});

test("changed local snapshots invalidate the earlier grant; concurrent readers share the stable version", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  const [one, two] = await Promise.all([desktopCatalog(f.home), desktopCatalog(f.home)]);
  assert.equal(one, two);
  f.before = (method) => {
    if (method !== "thread/items/list") return;
    const db = new DatabaseSync(f.path);
    try {
      db.exec("UPDATE local_thread_catalog SET missing_candidate=1");
    } finally {
      db.close();
    }
  };
  await assert.rejects(f.read(id), { code: "forbidden" });
  assert.equal((await desktopCatalog(f.home)).rows.length, 0);
});

test("a native cursor cannot move to another verified directory between two pages", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  f.items = history(randomUUID(), 65);
  const first = await f.read(id);
  assert(first.verifiedCwd && first.nextCursor);
  f.roots[0].cwd = join(f.home, "other");
  const db = new DatabaseSync(f.path);
  try {
    db.prepare("UPDATE local_thread_catalog SET cwd=?").run(f.roots[0].cwd);
  } finally {
    db.close();
  }
  const previous = { readingScope: first.readingScope, expectedCwd: first.verifiedCwd };
  await assert.rejects(f.read(id, { ...previous, cursor: first.nextCursor }), {
    code: "forbidden",
  });
  await assert.rejects(f.read(id, { ...previous, refresh: true }), { code: "forbidden" });
  assert.equal(f.requests("thread/items/list").length, 1);
});

test("large JSON-escaped Unicode pages advance from Desktop's reduced page, not a local slice", async (t) => {
  const f = await fixture(t);
  const { id } = f.roots[0];
  f.items = history(randomUUID(), 40);
  for (const row of f.items) row.item.text = '"\t我'.repeat(4600);
  const first = await f.read(id);
  assert.equal(first.nextCursor, "page:20");
  assert.equal(first.messages.length, 20);
  assert(Buffer.byteLength(JSON.stringify(first)) < 1024 * 1024);
  const older = await f.read(id, { readingScope: first.readingScope, cursor: first.nextCursor });
  assert.deepEqual(
    [...older.messages, ...first.messages].map((m) => +m.id),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.equal(older.nextCursor, undefined);
});
