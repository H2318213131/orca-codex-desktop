import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "../plugin/worker/main.mjs";
import { randomUUID } from "node:crypto";
test("fail closed on stale ids, unexpected commands, disabled writes and deactivation", async () => {
  let handle,
    enabled = false;
  const calls = [];
  const dispose = register(
    {
      settings: { get: async () => enabled },
      panels: {
        handle: (name, fn) => {
          handle = fn;
        },
      },
    },
    async () => ({
      catalog: async () => ({
        projects: [{ id: "p", revision: "expected", name: "Test" }],
        threads: [{ id: "allowed" }],
      }),
      read: async (id) => ({ sides: [], id }),
      send: async (id) => {
        calls.push(id);
        return { status: "ok", id };
      },
      start: async (p) => {
        calls.push(p);
        return { status: "ok", id: "new" };
      },
    }),
  );
  await handle({ kind: "list" });
  const send = { kind: "send", text: "test", id: "allowed", request: randomUUID() };
  assert.deepEqual(await handle(send), { error: "readOnly" });
  enabled = true;
  assert.deepEqual(await handle(send), { error: "stale" });
  await handle({ kind: "read", id: send.id });
  assert.deepEqual(await handle({ ...send, request: "" }), { error: "invalid" });
  assert.deepEqual(await handle({ ...send, id: "unlisted" }), { error: "stale" });
  assert.deepEqual(await handle({ ...send, text: "/compact" }), { error: "invalid" });
  assert.deepEqual(
    await handle({ kind: "create", text: "t", project: "unknown", request: randomUUID() }),
    {
      error: "stale",
    },
  );
  assert.deepEqual(await handle(send), { id: "allowed" });
  await handle({
    kind: "create",
    text: "t",
    project: "p",
    revision: "fake",
    request: randomUUID(),
  });
  dispose();
  assert.ok((await handle(send)).error);
  assert.deepEqual(calls, ["allowed", { id: "p", revision: "expected", name: "Test" }]);
});

test("diagnosis is read-only and changing the data home revokes old selections", async () => {
  let handle;
  const prefs = { allowSend: true, codexHome: "F:/数据 One", recentRange: "3d" };
  const homes = [];
  const actions = [];
  register(
    {
      settings: { get: async (key) => prefs[key] },
      panels: {
        handle: (_, fn) => {
          handle = fn;
        },
      },
    },
    async (home) => {
      homes.push(home);
      return {
        diagnose: async () => {
          actions.push("check");
          return "ready";
        },
        catalog: async (range) => {
          actions.push(range);
          return { threads: [{ id: "t" }], projects: [] };
        },
        send: async () => {
          throw Error("Unexpected send");
        },
      };
    },
  );
  assert.deepEqual(await handle({ kind: "diagnose" }), { diagnostic: "ready" });
  assert.deepEqual(actions, ["check"]);
  await handle({ kind: "list" });
  prefs.codexHome = "G:/new";
  assert.deepEqual(await handle({ kind: "send", id: "t", text: "message" }), { error: "stale" });
  assert.deepEqual(homes, ["F:/数据 One", "G:/new"]);
  assert.deepEqual(actions, ["check", "3d"]);
});

test("changing the folder or disabling then restoring permission invalidates a pending send", async () => {
  const listeners = new Set();
  const observed = [];
  let handle, action;
  const settings = {
    get: async (key) => (key === "allowSend" ? true : ""),
    onDidChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const dispose = register(
    {
      settings,
      panels: {
        handle: (_, fn) => {
          handle = fn;
        },
      },
    },
    async () => ({
      catalog: async () => ({ projects: [], threads: [{ id: "thread" }] }),
      read: async () => ({ sides: [] }),
      send: async (id, text, allowed) => {
        observed.push(await allowed());
        for (const fn of listeners) fn({ key: action });
        observed.push(await allowed());
        return { status: "unknown" };
      },
    }),
  );
  for (action of ["allowSend", "codexHome"]) {
    await handle({ kind: "list" });
    await handle({ kind: "read", id: "thread" });
    assert.deepEqual(
      await handle({ kind: "send", text: "draft", id: "thread", request: randomUUID() }),
      {
        error: "unconfirmed",
      },
    );
  }
  dispose();
  assert.deepEqual(observed, [true, false, true, false]);
  assert.equal(listeners.size, 0);
});

test("session settings require a fresh read, explicit confirmation and unchanged local authorization", async () => {
  let handle,
    onChange,
    enabled = false;
  const prefs = { codexHome: "", allowSend: true, allowSessionChanges: false };
  const revision = "a".repeat(64);
  const log = [];
  const stop = register(
    {
      settings: {
        get: async (k) => prefs[k],
        onDidChange: (f) => {
          onChange = f;
        },
      },
      panels: {
        handle: (_, cb) => {
          handle = cb;
        },
      },
    },
    async () => ({
      catalog: async () => ({ threads: [{ id: "a" }, { id: "b" }], projects: [] }),
      read: async () => ({ sides: [] }),
      inspect: async () => ({ menu: { revision } }),
      configure: async (a, allowed) => {
        if (enabled) {
          onChange({ key: "allowSessionChanges" });
          onChange({ key: "allowSessionChanges" });
        }
        if (!(await allowed())) return { status: "cancelled" };
        log.push(a.id);
        return { status: "ok" };
      },
    }),
  );
  const change = {
    kind: "configure",
    id: "a",
    revision,
    confirmed: true,
    option: "permission",
    value: "read-only",
  };
  const load = () => handle({ kind: "inspect", section: "options", id: "a" });
  await handle({ kind: "list" });
  assert.equal((await load()).error, "stale");
  await handle({ kind: "read", id: "a" });
  assert.equal((await load()).canManage, false);
  assert.equal((await handle(change)).error, "settingsLocked");
  prefs.allowSessionChanges = true;
  onChange({ key: "allowSessionChanges" });
  assert.equal((await handle(change)).error, "stale");
  assert.equal((await load()).canManage, true);
  assert.equal((await handle({ ...change, id: "b" })).error, "stale");
  assert.equal((await handle({ ...change, confirmed: false })).error, "stale");
  assert.equal((await handle({ ...change, revision: "bad" })).error, "stale");
  await handle({ kind: "read", id: "b" });
  assert.equal((await handle(change)).error, "stale");
  await handle({ kind: "read", id: "a" });
  await load();
  enabled = true;
  assert.equal((await handle(change)).error, "cancelled");
  enabled = false;
  assert.deepEqual(log, []);
  await load();
  assert.deepEqual(await handle(change), { updated: true });
  assert.equal((await handle(change)).error, "stale");
  assert.deepEqual(log, ["a"]);
  stop();
});
