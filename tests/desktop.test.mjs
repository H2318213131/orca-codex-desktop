import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { invokeDesktop, resolveDesktop } from "../provider/bridge/page.ts";
import { desktopPageEndpoint } from "../provider/bridge/endpoint.ts";
import { startChat } from "../provider/bridge/send.ts";
import { liveProjectLayout } from "../provider/bridge/catalog.ts";
import { recentCodexThreads } from "../provider/bridge/threads.ts";

// Same fixed adapter that runs in Desktop, with a synthetic client. Never contacts a real listener.
const call = Function("return (" + invokeDesktop + ")")();
const port = 19643;
test("identity: exclude the floating pet and refuse ambiguous or nonlocal endpoints", () => {
  const primary = {
    type: "page",
    url: "app://-/index.html",
    webSocketDebuggerUrl: "ws://127.0.0.1:19643/devtools/page/123-ab",
  };
  const pet = { ...primary, url: primary.url + "?initialRoute=%2Favatar-overlay" };
  assert.equal(desktopPageEndpoint([pet, primary], port), primary.webSocketDebuggerUrl);
  for (const targets of [
    [pet],
    [primary, primary],
    [{ ...primary, webSocketDebuggerUrl: "ws://192.0.2.1:19643/devtools/page/a" }],
  ]) {
    assert.throws(() => desktopPageEndpoint(targets, port));
  }
});

function modern() {
  const targets = [],
    loaded = [];
  const runtime = Object.assign(
    () => ({
      N: (params) => {
        targets.push(params.target);
        const accepted =
          params.turnTrigger === "composer" &&
          !params.additionalUserInput.length &&
          params.projectlessOutputDirectory === undefined;
        return {
          kind: "creation",
          result: {
            status: "created",
            conversationId: randomUUID(),
            firstTurn: { status: accepted ? "accepted" : "unknown" },
          },
        };
      },
    }),
    {
      c: {
        Wbxh: { exports: { M: () => {}, F: () => [] } },
        ndjw: { exports: { G: {} } },
        GaA7: {
          exports: {
            appServices: {
              projects: {
                removeLocal: () => {
                  throw Error("not allowed");
                },
              },
            },
          },
        },
      },
      m: {},
      u: (id) => "assets/async/" + id + ".deaf.js",
      e: async (id) => {
        loaded.push(id);
        if (id === 632354 && loaded.includes(992177)) runtime.m.A8df = true;
      },
    },
  );
  return {
    targets,
    loaded,
    runtime,
    scope: { get: () => null },
    queries: {
      getQueryState: (key) =>
        key[2].includes("local-projects")
          ? {
              status: "success",
              data: { value: { one: { name: "Fixture", rootPaths: ["C:\\Test"] } } },
            }
          : null,
      getQueryData: () => null,
    },
  };
}

test("26.1218 resolves the local manager, project and tab together and rejects mixed owners", async () => {
  const c = modern();
  const atom = {};
  const tabs = {};
  const client = { sendRequest() {} };
  const scope = {
    node: {},
    queryClient: c.queries,
    get(key) {
      if (key === atom) return { forHost: (host) => (host === "local" ? client : null) };
      if (key === tabs)
        return [{ tabId: "sidechat:side", tabKind: "local-side-chat", hostId: "local", threadId: "parent" }];
      throw Error("unexpected atom");
    },
  };
  const entry = { exports: { p: atom } };
  const marker = () => "AppServerManager RPC is unavailable";
  const registry = { tR6j: entry, J3me: c.runtime.c.GaA7, Iyi6: { exports: { S: tabs } } };
  const runtime = Object.assign((id) => {
    assert.equal(id, "efTH");
    return c.runtime();
  }, { c: registry, m: { tR6j: marker, efTH: true } });
  const resolve = Function(
    "window", "document", "load",
    "return (" + resolveDesktop.replace("import(script.src)", "load(script.src)") + ")()",
  );
  const connect = () => resolve(
    { __codexRoot: { _internalRoot: { current: { memoizedState: { memoizedState: scope } } } } },
    { scripts: [{ src: "app://-/assets/123.abc.js" }] },
    async () => ({ __webpack_require__: runtime }),
  );
  const bridge = await connect();
  assert.equal(bridge.client, client);
  const list = await call(bridge, "projects", {});
  assert.equal(list.pinnedSides[0].id, "side");
  assert.ok(list.rows[0].revision);
  const result = await call(bridge, "createChat", { kind: "createProjectlessChat", text: "test" });
  assert.equal(result.status, "ok");
  assert.deepEqual(c.targets, [{ type: "projectless" }]);
  registry.Dgwo = entry;
  runtime.m.Dgwo = marker;
  await assert.rejects(connect(), /unavailable/);
  delete registry.tR6j;
  runtime.m.Dgwo = () => "unrelated module";
  await assert.rejects(connect(), /unavailable/);
});

test("cold and preloaded creation preserve the official target and never retry a failed write", async () => {
  const c = modern();
  const plain = { kind: "createProjectlessChat", text: "ok" };
  assert.equal((await call(c, "createChat", plain)).status, "ok");
  assert.deepEqual(c.loaded, [992177, 632354]);
  const { rows } = await call(c, "projects", {});
  const params = {
    kind: "createChat",
    id: "one",
    revision: rows[0].revision,
    root: "C:\\Test",
    text: "ok",
  };
  assert.equal((await call(c, "createChat", { ...params, revision: "old" })).status, "stale");
  assert.equal((await call(c, "createChat", params)).status, "ok");
  assert.deepEqual(c.targets, [
    { type: "projectless" },
    { type: "project", projectId: "one", rootPath: "C:\\Test", environment: { type: "local" } },
  ]);
  assert.deepEqual(c.loaded, [992177, 632354]);
  assert.equal(
    (
      await call(
        {
          ...c,
          runtime: Object.assign(
            () => ({
              N: () => {
                throw Error("unknown signature");
              },
            }),
            c.runtime,
          ),
        },
        "createChat",
        plain,
      )
    ).status,
    "unavailable",
  );
  assert.equal(c.targets.length, 2);
  await assert.rejects(call(c, "removeProject", params), /Unsupported operation/);
});

test("missing receipts and concurrent clicks cannot dispatch the same request twice", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "codex-receipts-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  let dispatches = 0;
  const config = {
    home: root,
    receipts: root,
    connect: async () => ({
      call: async (method) => {
        assert.equal(method, "createChat");
        dispatches++;
        throw Error("no response");
      },
      close() {},
    }),
  };
  const input = { kind: "createProjectlessChat", request: randomUUID(), text: "Example" };
  const results = await Promise.all([startChat(config, input), startChat(config, input)]);
  assert.deepEqual(results.map((s) => s.status).sort(), ["busy", "unknown"]);
  assert.equal((await startChat(config, input)).status, "unknown");
  assert.equal((await startChat(config, { ...input, text: "Other" })).status, "stale");
  assert.equal((await startChat(config, { ...input, text: "/cmd" })).status, "invalid");
  assert.equal(dispatches, 1);
});

test("chat ownership and pins take precedence over a matching project directory", () => {
  const settings = new Map([["projectless-thread-ids", ["chat"]]]);
  const layout = liveProjectLayout(settings, {
    status: "ok",
    rows: [{ id: "p", name: "Docs", rootPaths: ["C:\\Docs"] }],
    order: ["p"],
    pinnedThreadIds: ["chat"],
  });
  const row = layout.place(
    { id: "chat", project: "C:\\Docs", archived: false, updated: 12, title: "Fixture" },
    "p",
  );
  assert.equal(row.group, "chats");
  assert.equal(row.pinned, true);
  assert.deepEqual(recentCodexThreads([row]), []);
});

test("a steering message retains the preceding partial answer without exposing attachment bytes", async () => {
  const first = { id: "b", type: "agentMessage", text: "First answer" };
  const steer = {
    id: "c",
    type: "userMessage",
    content: [{ type: "image", url: "private-bytes" }],
  };
  const last = { id: "d", type: "agentMessage", text: "Next answer" };
  const client = {
    getConversation: () => ({
      turnHistory: { entitiesByKey: { x: { turnId: "t", items: [first, steer, last] } } },
    }),
    sendRequest: async () => ({ data: [last, steer].map((item) => ({ item, turnId: "t" })) }),
  };
  const data = await call({ client }, "thread/items/list", { threadId: "fixture", limit: 40 });
  assert.deepEqual(
    data.data.map((row) => row.item.id),
    ["d", "c", "b"],
  );
  assert(!JSON.stringify(data).includes("private-bytes"));
});
