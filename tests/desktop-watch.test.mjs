import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { invokeDesktop } from "../provider/bridge/page.ts";
import { desktopWatcher } from "../provider/bridge/watch.ts";

const invoke = Function("return (" + invokeDesktop + ")")();
const id = randomUUID();
const turnId = randomUUID();
const flush = () => new Promise(setImmediate);

function fixture(t, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners = new Set(),
    calls = [],
    readers = [];
  const client = {
    subscribe({ type, key, methods, listener }) {
      assert.equal(type, "notification");
      assert.deepEqual(key, { hostId: "local" });
      assert(methods.includes("item/agentMessage/delta"));
      assert(!methods.includes("item/commandExecution/outputDelta"));
      listeners.add(listener);
      return { [Symbol.dispose]: () => listeners.delete(listener) };
    },
    sendRequest() {
      assert.fail("unexpected history or metadata read");
    },
    ...options,
  };
  const bridge = { client };
  const request = (params) => {
    calls.push(params);
    return invoke(bridge, "watch", params);
  };
  const watch = desktopWatcher(request);
  function open(threadId = id) {
    const view = new AbortController(),
      frames = [];
    const closed = watch(threadId, view.signal, (event) => frames.push(event));
    const reader = { view, frames, closed };
    readers.push(reader);
    return reader;
  }
  t.after(async () => {
    for (const reader of readers) reader.view.abort();
    await Promise.all(readers.map((reader) => reader.closed));
    assert.equal(listeners.size, 0);
  });
  function emit(method, params = {}) {
    for (const listener of listeners)
      listener({ method, params: { threadId: id, turnId, ...params } });
  }
  async function advance(ms) {
    await flush();
    t.mock.timers.tick(ms);
    await flush();
  }
  return { open, emit, advance, listeners, bridge, calls, request };
}

test("two views share one local subscriber and independently release their cursors", async (t) => {
  const { open, emit, advance, listeners, calls } = fixture(t);
  const a = open();
  await advance(0);
  assert.deepEqual(a.frames, [{ kind: "ready" }]);
  assert.equal(calls.length, 2);
  await advance(60_000);
  await advance(60_000);
  assert.equal(calls.length, 4);
  assert.equal(a.frames.length, 1);
  emit("item/started", { item: { type: "agentMessage", id: "answer", text: "开😀" } });
  await advance(100);
  emit("item/agentMessage/delta", { itemId: "answer", delta: "头" });
  const b = open();
  await advance(100);
  assert.equal(listeners.size, 1);
  const streams = [{ turnId, itemId: "answer", text: "开😀头" }];
  assert.deepEqual(a.frames.at(-1), { kind: "change", incremental: true, streams });
  assert.deepEqual(b.frames, [{ kind: "ready", streams }]);
  a.view.abort();
  assert.equal(await a.closed, "closed");
  assert.equal(listeners.size, 1);
  emit("item/agentMessage/delta", { threadId: randomUUID(), itemId: "answer", delta: "other" });
  emit("item/agentMessage/delta", { hostId: "remote", itemId: "answer", delta: "other" });
  for (const delta of ["接", "着", "读"])
    emit("item/agentMessage/delta", { itemId: "answer", delta });
  await advance(100);
  assert.equal(b.frames.length, 2);
  assert.equal(b.frames[1].streams[0].text, "开😀头接着读");
  assert.equal(a.frames.length, 3);
  emit("item/completed", { item: { id: "answer" } });
  emit("item/started", {
    item: { type: "userMessage", clientId: randomUUID(), content: "private" },
  });
  emit("item/started", { item: { type: "commandExecution", id: "cmd", command: "private" } });
  emit("item/commandExecution/outputDelta", { itemId: "cmd", delta: "private" });
  await advance(100);
  assert.deepEqual(b.frames.at(-1), { kind: "change" });
  b.view.abort();
  assert.equal(await b.closed, "closed");
  assert.equal(listeners.size, 0);
  assert.equal(calls.filter((c) => c.stop).length, 2);
});

test("pure queue batches do not dirty history and account changes supersede buffered text", async (t) => {
  const { open, emit, advance, listeners } = fixture(t);
  const a = open(),
    b = open(randomUUID());
  await advance(0);
  emit("thread/queue/changed");
  emit("thread/queue/changed");
  await advance(100);
  assert.deepEqual(a.frames.at(-1), { kind: "change", queueOnly: true });
  emit("thread/queue/changed");
  emit("thread/status/changed");
  await advance(100);
  assert.deepEqual(a.frames.at(-1), { kind: "change" });
  assert.equal(b.frames.length, 1);
  emit("item/started", { item: { type: "agentMessage", id: "a", text: "private" } });
  emit("account/updated", { threadId: undefined });
  assert.deepEqual(await Promise.all([a.closed, b.closed]), ["identity", "identity"]);
  await advance(500);
  assert.equal(a.frames.length, 3);
  assert.equal(listeners.size, 0);
  const fresh = open();
  await advance(0);
  assert.deepEqual(fresh.frames, [{ kind: "ready" }]);
  emit("thread/archived");
  assert.equal(await fresh.closed, "identity");
});

test("joining mid-reply accepts only a matching baseline, once, and fences a retired probe", async (t) => {
  const snapshot = (text) => ({
    hostId: "local",
    threadId: id,
    turnHistory: {
      entitiesByKey: new Map([
        [
          "turn",
          {
            status: "inProgress",
            turnId,
            items: [{ type: "agentMessage", id: "a", text }],
          },
        ],
      ]),
    },
  });
  const stale = Promise.withResolvers(),
    late = Promise.withResolvers();
  const snapshots = [stale.promise, snapshot("tail"), snapshot("early tailtail"), late.promise];
  const { open, emit, advance } = fixture(t, { getConversation: () => snapshots.shift() });
  const a = open();
  await advance(0);
  const delta = (text) => emit("item/agentMessage/delta", { itemId: "a", delta: text });
  delta("tail");
  delta("tail");
  stale.resolve(snapshot("tail"));
  await advance(100);
  await advance(250);
  assert.deepEqual(a.frames.at(-1), { kind: "change" });
  await advance(100);
  await advance(30);
  assert.equal(a.frames.at(-1).streams[0].text, "early tailtail");
  delta("!");
  await advance(100);
  assert.equal(a.frames.at(-1).streams[0].text, "early tailtail!");
  emit("turn/completed");
  await advance(100);
  delta("late");
  emit("turn/completed");
  late.resolve(snapshot("discard late"));
  await advance(500);
  assert.deepEqual(a.frames.at(-1), { kind: "change" });
  assert.equal(snapshots.length, 0);
});

test("unsupported, cancelled, malformed, or lost subscriptions cannot expose untrusted data", async (t) => {
  const { open, calls } = fixture(t, { subscribe: undefined });
  assert.equal(await open().closed, "unsupported");
  assert.equal(calls.length, 2);
  const view = new AbortController();
  view.abort();
  const unexpected = () => assert.fail("unexpected subscription");
  assert.equal(await desktopWatcher(unexpected)(id, view.signal, unexpected), "closed");
  assert.equal(
    await desktopWatcher(unexpected)("bad", new AbortController().signal, unexpected),
    "unsupported",
  );
  const results = [];
  const watch = desktopWatcher(async ({ version, stop }) => {
    if (stop) return {};
    if (version) throw Error("closed");
    return {
      status: "ok",
      version: "first",
      incremental: true,
      streams: [{ turnId, itemId: "a", text: "private", command: "private" }],
    };
  });
  assert.equal(
    await watch(id, new AbortController().signal, (event) => results.push(event)),
    "disconnected",
  );
  assert.deepEqual(results, [{ kind: "ready" }]);
});

test("unacknowledged and late subscription handles are reclaimed without a history read", async (t) => {
  const { request, advance, listeners, bridge } = fixture(t);
  const target = { threadId: id, owner: randomUUID() };
  const { version } = await request(target);
  const pending = request({ ...target, version });
  await advance(60_000);
  assert.deepEqual(await pending, { status: "ok", version });
  await advance(60_000);
  assert.equal(listeners.size, 0);
  assert.equal((await request({ ...target, version })).status, "unavailable");
  const late = Promise.withResolvers();
  let released = 0;
  bridge.client.subscribe = () => late.promise;
  const opening = request(target);
  await request({ ...target, stop: true });
  late.resolve({
    [Symbol.dispose]() {
      released++;
    },
  });
  assert.equal((await opening).status, "unavailable");
  assert.equal(released, 1);
});
