import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { desktopReadingScope } from "../provider/bridge/connection.ts";
import { invokeDesktop } from "../provider/bridge/page.ts";

const call = Function("return (" + invokeDesktop + ")")();
const id = randomUUID();
const turnId = randomUUID();

test("reading scope stays inside the bridge and rejects a change during hashing", async () => {
  const auth = { chatGptAuthenticatedAccountId$: "account", chatGptAuthenticatedUserId$: "user" };
  const store = { account: "synthetic-account", user: "synthetic-user" };
  const bridge = {
    runtime: { c: { tIwb: { exports: auth } } },
    scope: { get: (key) => store[key] },
  };
  const read = () => call(bridge, "projects", { readingScopeOnly: true, readingScope: true });
  const first = await read();
  assert.match(desktopReadingScope(first), /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(first), ["status", "readingScope"]);
  assert.equal(desktopReadingScope({ ...first, status: "unavailable" }), undefined);
  assert.equal(desktopReadingScope({ status: "ok", readingScope: "invalid" }), undefined);
  assert.deepEqual(await call(bridge, "projects", { readingScope: true, opening: true }), first);
  let switched = false;
  bridge.scope.get = (key) => {
    const value = store[key];
    if (key === "user" && !switched) {
      switched = true;
      store.user = "other-user";
    }
    return value;
  };
  assert.equal(desktopReadingScope(await read()), undefined);
  assert.notEqual(desktopReadingScope(await read()), first.readingScope);
  delete bridge.runtime.c.tIwb;
  assert.deepEqual(await read(), { status: "ok" });
});

test("the list peeks only at eligible loaded metadata, without opening conversations", async () => {
  const rows = [
    { id, source: "cli", cwd: "C:\\fixture", status: { type: "idle" }, updatedAt: 1 },
    ...["shared", "restricted"].map((threadAccess) => ({
      id: randomUUID(),
      source: "cli",
      cwd: "C:\\fixture",
      threadAccess,
    })),
  ];
  const state = { firstUnread: { type: "turn", private: "secret" }, revision: randomUUID() };
  const peeked = [],
    requests = [];
  let opened = 0;
  const bridge = {
    managerId: "tR6j",
    scope: {},
    runtime: {
      c: {
        QyeS: {
          exports: {
            V: (_scope, key) => {
              peeked.push(key);
              return {
                latestTurnId: turnId,
                latestTurnStatus: "completed",
                unansweredAsyncQuestions: { turnId, status: "completed", questionIds: ["secret"] },
              };
            },
          },
        },
      },
    },
    client: {
      getConversation() {
        opened++;
      },
      async sendRequest(method, args) {
        requests.push(method);
        assert(!("checkPendingAsync" in args));
        if (method === "thread/list") return { data: rows, readStates: { [id]: state } };
        if (method === "thread/read") return { thread: rows[0], readState: state };
        if (method === "thread/loaded/list") return { data: [id], nextCursor: "more" };
        assert.fail(method);
      },
    },
  };
  const list = () =>
    call(bridge, "thread/list", {
      checkPendingAsync: true,
      includedThreadIds: rows.map((row) => row.id),
    });
  const { data } = await list();
  assert.deepEqual(peeked, [{ hostId: "local", threadId: id }]);
  assert.equal(data[0].hasPendingAsync, true);
  assert.equal(data[1].access, "restricted");
  assert.equal(data[2].access, "restricted");
  assert(!JSON.stringify(data).includes("secret"));
  assert.deepEqual(data[0].officialRead, { unread: true, revision: state.revision });
  const read = await call(bridge, "thread/read", { threadId: id, includeTurns: false });
  assert.deepEqual(read.thread.officialRead, data[0].officialRead);
  bridge.managerId = "Dgwo";
  assert.equal((await list()).data[0].officialRead, undefined);
  assert.deepEqual(await call(bridge, "thread/loaded/list", {}), {
    data: [id],
    nextCursor: "more",
  });
  assert.equal(opened, 0);
  assert.deepEqual(requests, ["thread/list", "thread/read", "thread/list", "thread/loaded/list"]);
  await assert.rejects(call(bridge, "thread/readState/update", {}), /Unsupported operation/);
});

test("the latest turn exposes only status and a pending question marker, never its contents", async () => {
  const question = {
    type: "agentMessage",
    delivery: "async",
    id: "question",
    questions: [{ title: "private" }],
  };
  const turn = { id: turnId, status: "inProgress", items: [question] };
  const live = { turnId, items: [question] };
  const client = {
    async sendRequest(method, args) {
      assert.equal(method, "thread/turns/list");
      assert.deepEqual(args, {
        threadId: id,
        limit: 1,
        itemsView: "summary",
        sortDirection: "desc",
      });
      return { data: [turn, { id: "other" }] };
    },
    getConversation: () => ({ threadId: id, turnHistory: { entitiesByKey: { live } } }),
  };
  const latest = async () => {
    const { data } = await call({ client }, "thread/turns/list", {
      threadId: id,
      limit: 8,
      itemsView: "all",
      questionState: true,
    });
    assert.equal(data.length, 1);
    assert(!JSON.stringify(data).includes("private"));
    return data[0];
  };
  assert.deepEqual((await latest()).question, { id: "question" });
  live.items.push({ type: "agentMessage", text: "private", id: "continued" });
  assert.deepEqual((await latest()).question, { id: "question", continued: true });
  question.questions[0].isSecret = true;
  assert.equal((await latest()).question, undefined);
  turn.status = "failed";
  assert.equal((await latest()).status, "failed");
});
