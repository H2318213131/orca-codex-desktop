import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionController } from "../plugin/worker/connection.mjs";
import { register } from "../plugin/worker/main.mjs";

function harness(opts = {}) {
  const alerts = [],
    states = [],
    checks = [],
    listeners = new Set();
  let connect,
    handler,
    serviceState = opts.state ?? "noListener";
  const orca = {
    host: {
      async call(method, p) {
        if (method === "statusBar.update") {
          if (opts.headless) throw Error("unavailable");
          states.push(p);
          return { ok: true };
        }
        assert.equal(method, "notifications.show");
        alerts.push(p);
        return { delivered: false };
      },
    },
    commands: {
      register(id, callback) {
        assert.equal(id, "codex.connect");
        connect = callback;
        return {
          dispose() {
            connect = undefined;
          },
        };
      },
    },
    panels: {
      handle(_, fn) {
        handler = fn;
      },
    },
    settings: {
      async get(k) {
        return k === "autoStartCodex" ? (opts.auto ?? true) : undefined;
      },
      onDidChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
  };
  const service = {
    async diagnose() {
      return opts.diagnose ? opts.diagnose() : serviceState;
    },
    async catalog() {
      return { projects: [], threads: [{ id: "fixture" }] };
    },
  };
  let link;
  const stop = register(
    orca,
    async () => service,
    undefined,
    (api, diagnose) => {
      link = connectionController(
        api,
        diagnose,
        async (launch, signal) => {
          checks.push(launch);
          if (opts.wait) return opts.wait(signal);
          if (opts.windows === "ready") serviceState = "ready";
          return opts.windows ?? "normal";
        },
        async () => {},
      );
      return link;
    },
  );
  return {
    stop,
    link,
    alerts,
    states,
    checks,
    retry: () => connect(),
    invoke: (action) => handler(action),
    change: (key) => {
      for (const fn of listeners) fn({ key });
    },
  };
}

test("already connected: no launch, no notification, no directory until the panel opens", async () => {
  const app = harness({ state: "ready" });
  assert.equal(await app.link.pending(), "ready");
  assert.deepEqual(app.checks, []);
  assert.deepEqual(app.alerts, []);
  assert.equal(app.states.at(-1).visible, false);
  assert.equal((await app.invoke({ kind: "list" })).threads[0].id, "fixture");
  app.stop();
});

test("a newly started client can expose its port before its catalog without another launch", async () => {
  const states = ["noListener", "unverified", "incompatible", "noIndex", "ready"];
  const app = harness({ windows: "ready", diagnose: async () => states.shift() });
  assert.equal(await app.link.pending(), "ready");
  assert.deepEqual(app.checks, [true]);
  assert.deepEqual(app.alerts, []);
  assert.equal(states.length, 0);
  app.stop();
});

test("a live port never counts as a readable directory or triggers a second launch", async () => {
  const sequence = ["incompatible", "noIndex", "ready"];
  const warming = harness({ diagnose: async () => sequence.shift() });
  assert.equal(await warming.link.pending(), "ready");
  assert.deepEqual(warming.checks, []);
  assert.deepEqual(warming.alerts, []);
  warming.stop();

  const broken = harness({ state: "incompatible" });
  assert.equal(await broken.link.pending(), "incompatible");
  assert.equal(broken.states.at(-1).visible, true);
  assert.equal(broken.alerts.length, 1);
  assert.deepEqual(await broken.invoke({ kind: "connect" }), { diagnostic: "incompatible" });
  assert.deepEqual(broken.checks, []);
  broken.stop();
});

test("a cold panel, an automatic check and a status click share one connection attempt", async () => {
  const app = harness({ windows: "ready" });
  const [state, list] = await Promise.all([
    app.link.pending(),
    app.invoke({ kind: "list" }),
    app.retry(),
  ]);
  assert.equal(state, "ready");
  assert.equal(list.threads.length, 1);
  assert.deepEqual(app.checks, [true]);
  assert.equal(app.alerts.length, 0);
  app.stop();
});

test("one warning for a normally running copy, retry only after explicit action", async () => {
  const opts = { windows: "normal" };
  const app = harness(opts);
  assert.equal(await app.link.pending(), "normal");
  assert.equal(app.alerts.length, 1);
  assert.match(app.alerts[0].body, /托盘退出/);
  assert.equal(app.states.at(-1).visible, true);
  await app.link.check("startup");
  assert.equal(app.alerts.length, 1);
  opts.windows = "ready";
  assert.equal((await app.invoke({ kind: "connect" })).threads[0].id, "fixture");
  assert.equal(app.states.at(-1).visible, false);
  app.stop();
});

test("disabled auto start, a refused host and unverified listeners never launch", async () => {
  for (const opts of [
    { auto: false, windows: "stopped" },
    { headless: true },
    { state: "unverified", windows: "portConflict" },
  ]) {
    const app = harness(opts);
    await app.link.pending();
    assert(!app.checks.includes(true));
    assert.equal(app.alerts.length, opts.state === "unverified" ? 1 : 0);
    const bad = await app.invoke({ kind: "connect", port: 9090 });
    assert.deepEqual(bad, { error: "invalid" });
    app.stop();
  }
});

test("permission loss before inspection completes cannot start a program", async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const app = harness({ diagnose: () => pending });
  const result = app.link.pending();
  await new Promise(setImmediate);
  app.stop();
  release("noListener");
  assert.equal(await result, "cancelled");
  assert.equal(app.checks.length, 0);
  assert.equal(app.alerts.length, 0);
});

test("disposing a running check signals cancellation and discards late replies", async () => {
  let release, signal;
  const app = harness({
    wait(s) {
      signal = s;
      return new Promise((r) => {
        release = r;
      });
    },
  });
  const check = app.link.pending();
  await new Promise(setImmediate);
  app.stop();
  assert.equal(signal.aborted, true);
  release("timeout");
  assert.equal(await check, "cancelled");
  assert.equal(app.alerts.length, 0);
});
