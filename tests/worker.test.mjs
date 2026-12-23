import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "../plugin/worker/main.mjs";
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
  const send = { kind: "send", text: "test", id: "allowed" };
  assert.deepEqual(await handle(send), { error: "readOnly" });
  enabled = true;
  assert.deepEqual(await handle({ ...send, id: "unlisted" }), { error: "stale" });
  assert.deepEqual(await handle({ ...send, text: "/compact" }), { error: "invalid" });
  assert.deepEqual(await handle({ kind: "create", text: "t", project: "unknown" }), {
    error: "stale",
  });
  assert.deepEqual(await handle(send), { id: "allowed" });
  await handle({ kind: "create", text: "t", project: "p", revision: "fake" });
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
    get: async (key) => key === "allowSend" ? true : "",
    onDidChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const dispose = register(
    { settings, panels: { handle: (_, fn) => { handle = fn; } } },
    async () => ({
      catalog: async () => ({ projects: [], threads: [{ id: "thread" }] }),
      send: async (id, text, allowed) => {
        observed.push(await allowed());
        for (const fn of listeners) fn({key: action});
        observed.push(await allowed());
        return { status: "unknown" };
      },
    }),
  );
  for (action of ["allowSend", "codexHome"]) {
    await handle({ kind: "list" });
    assert.deepEqual(await handle({ kind: "send", text: "draft", id: "thread" }), {
      error: "unconfirmed",
    });
  }
  dispose();
  assert.deepEqual(observed, [true, false, true, false]);
  assert.equal(listeners.size, 0);
});
