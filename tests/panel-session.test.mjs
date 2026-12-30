import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { deserialize, serialize } from "node:v8";
import { z } from "zod";
import { register } from "../plugin/worker/main.mjs";

const account = "a".repeat(64);
const turn = randomUUID();
function fixture(t, override = {}) {
  let handler,
    changed,
    sequence = 0;
  const reads = [],
    active = [],
    posts = [],
    events = [];
  const config = { allowSend: true, codexHome: "" };
  const service = {
    catalog: async () => ({
      projects: [],
      readingScope: account,
      threads: [
        { id: "A", title: "A", unread: true },
        { id: "B", title: "B", unread: undefined },
      ],
    }),
    async read(id, args) {
      assert.equal(args.readingScope, account);
      const { cursor, refresh, signal } = args;
      reads.push({ id, cursor, refresh, pending: args.pending });
      if (args.onVerified && !cursor && !refresh) {
        await args.onVerified(
          account,
          (signal, push) =>
            new Promise((done) => {
              const reader = { id, push, done, signal };
              active.push(reader);
              signal.addEventListener("abort", () => done("closed"), { once: true });
              events.push("armed");
              push({ kind: "ready" });
            }),
        );
      }
      signal.throwIfAborted();
      events.push("page");
      return {
        messages: [{ id, turnId: turn, text: "verified", user: false }],
        active: true,
        partial: false,
        sides: [],
        latestTurnId: turn,
        unread: undefined,
        readingScope: account,
        verifiedCwd: "test-project",
        nextCursor: cursor ? undefined : "private-cursor",
        deliveries: {},
      };
    },
    ...override,
  };
  const host = {
    settings: {
      get: async (key) => config[key],
      onDidChange(fn) {
        changed = fn;
        return () => {
          changed = null;
        };
      },
    },
    panels: {
      handle(name, fn) {
        assert.equal(name, "desktop");
        handler = fn;
      },
      post(name, data, options) {
        posts.push({ name, data: z.json().parse(data), target: options?.panel });
      },
    },
  };
  const stop = register(host, async () => service);
  t.after(stop);
  async function call(action, panel = "one", signal) {
    const result = await handler(action, { panel: { id: panel, surface: "panel" }, signal });
    return z.json().parse(deserialize(serialize(result)));
  }
  const open = (id = "A", panel = "one") => call({ kind: "read", visit: ++sequence, id }, panel);
  const listen = (page, panel = "one", signal) =>
    call({ kind: "follow", id: "A", token: page.token }, panel, signal);
  return {
    host,
    service,
    stop,
    call,
    open,
    listen,
    reads,
    posts,
    events,
    active,
    config,
    change: (key) => changed({ key }),
  };
}
test("a verified panel owns its listener, metadata, cursors and close signal", async (t) => {
  const f = fixture(t);
  const list = await f.call({ kind: "list" });
  assert(!("readingScope" in list));
  assert.deepEqual(f.reads, []);
  const page = await f.open();
  assert(page.token && page.before);
  assert(
    !(
      "readingScope" in page ||
      "verifiedCwd" in page ||
      "deliveries" in page ||
      "nextCursor" in page
    ),
  );
  assert.deepEqual(f.events, ["armed", "page"]);
  const first = f.active[0];
  const life = new AbortController();
  const listening = f.listen(page, "one", life.signal);
  await f.call({ kind: "list" }, "two");
  const other = await f.open("A", "two");
  assert.notEqual(other.token, page.token);
  assert.deepEqual(await f.listen(page, "two"), { live: "closed" });
  first.push({ kind: "change", queueOnly: true });
  assert.deepEqual(f.posts, []);
  const streams = [{ turnId: turn, itemId: "item", text: "next" }];
  first.push({ kind: "change", incremental: true, streams });
  assert.deepEqual(f.posts, [
    { target: "one", name: "desktop.changed", data: { token: page.token, dirty: false, streams } },
  ]);
  assert.equal(f.reads.length, 2);
  const action = { kind: "older", id: "A", before: page.before, token: page.token };
  assert.equal((await f.call(action, "two")).error, "stale");
  assert.equal((await f.call({ ...action, before: "private-cursor" })).error, "stale");
  await f.call(action);
  assert.equal(f.reads.at(-1).cursor, "private-cursor");
  life.abort();
  assert.deepEqual(await listening, { live: "closed" });
  assert(first.signal.aborted);
  assert(!f.active[1].signal.aborted);
  first.push({ kind: "change", streams });
  assert.equal(f.posts.length, 1);
  f.stop();
  assert(f.active[1].signal.aborted);
});

test("one request can receive a verified receipt before its slow answer", async (t) => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const f = fixture(t, {
    async send(id, text, allowed, request, owner, cwd) {
      assert(await allowed());
      assert.equal(owner, account);
      assert.equal(cwd, "test-project");
      entered.resolve(request);
      return gate.promise;
    },
  });
  await f.call({ kind: "list" });
  const page = await f.open();
  const request = randomUUID();
  const action = { kind: "send", id: "A", text: "sample", request };
  const write = f.call(action);
  assert.equal(await entered.promise, request);
  assert.equal((await f.call(action)).error, "busy");
  const read = f.service.read;
  f.service.read = async (...args) => ({
    ...(await read(...args)),
    deliveries: { [request]: "received", other: "completed" },
  });
  const update = await f.call({ kind: "refresh", id: "A", token: page.token });
  assert.deepEqual(update.receipt, { request, state: "received" });
  assert(!("deliveries" in update));
  assert(f.reads.at(-1).pending);
  gate.resolve({ status: "unknown" });
  assert.equal((await write).error, "unconfirmed");
});

test("a new session requires a verified list; disabled writes stay disabled on a late page", async (t) => {
  const f = fixture(t);
  const create = { kind: "create", request: randomUUID(), project: null, text: "hello" };
  assert.equal((await f.call(create)).error, "stale");
  await f.call({ kind: "list" });
  const read = f.service.read;
  f.service.read = async (...args) => {
    const result = await read(...args);
    f.config.allowSend = false;
    f.change("allowSend");
    return result;
  };
  const page = await f.open();
  assert.equal(page.enabled, false);
  assert(page.token);
  assert.equal((await f.call(create)).error, "readOnly");
});

test("SDK deadline renewal keeps one subscription and does not read history while idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(t);
  await f.call({ kind: "list" });
  const page = await f.open();
  const cycle = f.listen(page);
  t.mock.timers.tick(100000);
  assert.equal((await cycle).live, "renew");
  const next = f.listen(page);
  t.mock.timers.tick(100000);
  assert.equal((await next).live, "renew");
  assert.equal(f.reads.length, 1);
  assert.equal(f.active.length, 1);
  assert.deepEqual(f.posts, []);
  assert(!f.active[0].signal.aborted);
  t.mock.timers.tick(15001);
  assert(f.active[0].signal.aborted);
});

test("a delayed settings read, cancelled opening or stale list cannot steal a new visit", async (t) => {
  const f = fixture(t);
  await f.call({ kind: "list" });
  const block = Promise.withResolvers();
  const get = f.host.settings.get;
  f.host.settings.get = async (key) => (key === "codexHome" ? block.promise : get(key));
  const first = f.open("A");
  f.host.settings.get = get;
  const second = await f.open("B");
  assert(second.token);
  block.resolve("");
  assert.equal((await first).error, "cancelled");
  assert.deepEqual(
    f.reads.map((r) => r.id),
    ["B"],
  );
  const gate = Promise.withResolvers();
  const read = f.service.read;
  f.service.read = async (id, options) => {
    await gate.promise;
    options.signal.throwIfAborted();
    return read(id, options);
  };
  const cancelled = f.call({ kind: "read", id: "A", visit: 18 });
  await tick();
  await f.call({ kind: "leave", id: "A", visit: 18 });
  gate.resolve();
  assert.equal((await cancelled).error, "cancelled");
  const lazy = Promise.withResolvers();
  f.service.catalog = () => lazy.promise;
  const pending = f.call({ kind: "list" });
  await tick();
  const latest = await f.open("A");
  lazy.resolve({ projects: [], threads: [] });
  assert.equal((await pending).error, "cancelled");
  assert.equal(
    (await f.call({ kind: "refresh", id: "A", token: latest.token })).token,
    latest.token,
  );
  assert(!f.active.at(-1).signal.aborted);
});

test("a home change, identity loss and leaving a chat retire old frames", async (t) => {
  const f = fixture(t);
  await f.call({ kind: "list" });
  const start = await f.open();
  const stopped = f.listen(start);
  const a = f.active[0];
  await f.call({ kind: "leave", id: "A", token: start.token });
  assert.equal((await stopped).live, "closed");
  a.push({ kind: "change", streams: [{ text: "old" }] });
  assert.equal(f.posts.length, 0);
  const current = await f.open();
  const result = f.listen(current);
  f.active[1].done("identity");
  assert.equal((await result).live, "identity");
  assert.deepEqual(f.posts.at(-1).data, { token: current.token, revoked: true });
  assert.equal((await f.open()).error, "revoked");
  const fresh = await f.call({ kind: "list" });
  assert(fresh.reset);
  await f.open();
  f.change("codexHome");
  assert(f.active[2].signal.aborted);
  assert.equal((await f.open()).error, "stale");
});
