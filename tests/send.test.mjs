import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  codexSubmissionAccepted,
  createCodexSubmission,
  createNonSecureContextUuid,
} from "../plugin/src/submission.ts";
import { sendToIdle, startChat, writable } from "../provider/bridge/send.ts";
import { sessionTools } from "../provider/bridge/session.ts";
import { directory } from "../provider/bridge/threads.ts";

test("a verified receipt can beat a lost reply without completing a newer submission", async () => {
  const state = createCodexSubmission();
  const first = createNonSecureContextUuid();
  const second = createNonSecureContextUuid();
  assert.notEqual(first, second);
  const receipts = [];
  const reply = Promise.withResolvers();
  const invoked = state.send(
    first,
    () => reply.promise,
    (late) => receipts.push(late),
  );
  state.clear(first);
  state.receive(second, "completed");
  assert.equal(state.snapshot().state, "sending");
  const duplicate = () => assert.fail("must not dispatch");
  assert.equal(await state.send(second, duplicate), undefined);
  state.receive(first, "received");
  assert.ok(codexSubmissionAccepted(await invoked));
  assert.deepEqual(receipts, [false]);
  const lost = async () => {
    throw Error("timeout");
  };
  assert.equal(await state.send(second, lost, (late) => receipts.push(late)), "unknown");
  reply.resolve("unknown");
  state.receive(first, "completed");
  state.receive(second, "failed");
  state.receive(second, "interrupted");
  state.clear(first);
  assert.equal(await state.send("blocked", duplicate), undefined);
  assert.equal(state.snapshot().state, "unknown");
  state.receive(second, "completed");
  state.receive(second, "received");
  assert.deepEqual(receipts, [false, true]);
  assert.equal(state.snapshot().state, "received");
});

test("a receipt between RPC settlement and its continuation wins exactly once", async () => {
  const state = createCodexSubmission();
  const delivered = [];
  const sent = state.send(
    "r",
    async () => "unknown",
    (late) => delivered.push(late),
  );
  queueMicrotask(() => state.receive("r", "completed"));
  assert.equal(await sent, "received");
  assert.deepEqual(delivered, [false]);
  assert.equal(await state.send("failed", async () => "unavailable", assert.fail), "unavailable");
  state.receive("failed", "received");
  assert.equal(await state.send("check", async () => "unknown", assert.fail), "unknown");
  state.clear("check");
  assert.equal(state.snapshot(), undefined);
  state.receive("check", "received");
});

// Real verification and receipt files, isolated index and synthetic Desktop RPCs.
async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), "codex-send-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, "sqlite"));
  const id = randomUUID();
  const db = new DatabaseSync(join(home, "sqlite", "codex.db"));
  try {
    db.exec(`CREATE TABLE local_thread_catalog (
      thread_id, display_title, cwd, project_id, source_recency_at,
      source_created_at, host_id, missing_candidate
    )`);
    db.prepare("INSERT INTO local_thread_catalog VALUES (?, '', ?, '', 0, 0, 'local', 0)").run(
      id,
      home,
    );
  } finally {
    db.close();
  }
  const native = {
    state: "idle",
    resumed: "idle",
    owner: "a".repeat(64),
    allowed: true,
    calls: [],
    turn: () => ({ turn: { id: randomUUID() } }),
    created: () => ({ status: "ok", threadId: randomUUID() }),
    closed: 0,
  };
  const cfg = {
    home,
    receipts: join(home, "receipts"),
    connect: async () => ({
      async call(method, params) {
        native.calls.push({ method, params });
        native.before?.(method, params);
        if (method === "projects" && params.readingScope)
          return { status: "ok", readingScope: native.owner };
        if (method === "thread/list" && params.currentAccountOnly)
          return { data: [{ id, cwd: home }] };
        if (method === "thread/read" || method === "thread/resume") {
          const type = method === "thread/read" ? native.state : native.resumed;
          return { thread: { id, cwd: home, status: { type }, access: native.access } };
        }
        if (method === "turn/start") return native.turn();
        if (method === "createChat") return native.created();
        if (method === "permissionOptions") {
          return {
            status: "ok",
            permission: {
              revision: "c".repeat(64),
              current: "default",
              choices: ["default", "read-only"],
              busy: false,
            },
          };
        }
        if (method === "modelOptions") return { models: [] };
        if (method === "mcpStatus") return { status: "ok", servers: [] };
        if (method === "changePermission") return { status: "ok" };
        throw Error("unexpected method");
      },
      close() {
        native.closed++;
      },
    }),
  };
  const peer = writable(cfg, async () => native.allowed, native.owner);
  const calls = (method) => native.calls.filter((c) => c.method === method);
  const send = (request, text = "fixture") => sendToIdle(peer, id, request, text, directory(home));
  return { native, cfg, id, peer, calls, send };
}

test("the panel UUID reaches turn/start exactly once, including a lost reply and reconnect", async (t) => {
  const { cfg, native, id, send, calls } = await fixture(t);
  const request = createNonSecureContextUuid();
  native.turn = () => {
    throw Error("lost");
  };
  assert.equal((await send(request)).status, "unknown");
  native.state = "notLoaded";
  assert.equal((await send(request)).status, "unknown");
  assert.equal((await send(request, "changed")).status, "stale");
  assert.deepEqual(
    calls("turn/start").map((c) => c.params),
    [
      {
        threadId: id,
        clientUserMessageId: request,
        input: [{ type: "text", text: "fixture", text_elements: [] }],
      },
    ],
  );
  assert.equal(calls("thread/resume").length, 0);
  assert.equal(native.closed, 3);
  const receipt = join(cfg.receipts, request);
  assert.match(await readFile(receipt, "utf8"), /^[a-f0-9]{64}$/);
  await appendFile(receipt, "\n" + JSON.stringify({ status: "ok", threadId: randomUUID() }));
  assert.equal((await send(request)).status, "unknown");
  assert.equal(calls("turn/start").length, 1);
});

test("revoked access, missing or different owners and active turns prevent dispatch", async (t) => {
  const { native, calls, send } = await fixture(t);
  const owner = native.owner;
  for (native.owner of [undefined, "b".repeat(64)]) {
    assert.equal((await send(randomUUID())).status, "unavailable");
  }
  native.owner = owner;
  native.state = "active";
  assert.equal((await send(randomUUID())).status, "busy");
  native.state = "notLoaded";
  native.allowed = false;
  assert.equal((await send(randomUUID())).status, "unavailable");
  assert.equal(calls("thread/resume").length, 0);
  native.allowed = true;
  native.resumed = "active";
  assert.equal((await send(randomUUID())).status, "busy");
  assert.equal(calls("thread/resume").length, 1);
  assert.equal(calls("turn/start").length, 0);
  native.resumed = "idle";
  const request = randomUUID();
  assert.equal((await send(request)).status, "ok");
  assert.equal((await send(request)).status, "ok");
  assert.equal(calls("thread/resume").length, 2);
  assert.equal(calls("turn/start").length, 1);
});

test("projectless creation uses only its own receipt and keeps the scope private", async (t) => {
  const { native, cfg, calls, peer } = await fixture(t);
  const action = { kind: "createProjectlessChat", request: randomUUID(), text: "example" };
  const result = await startChat(peer, action);
  assert.equal(result.status, "ok");
  assert.deepEqual(await startChat(peer, action), result);
  const other = writable(cfg, async () => true, "b".repeat(64));
  assert.equal((await startChat(other, action)).status, "stale");
  native.owner = "b".repeat(64);
  assert.equal((await startChat(peer, action)).status, "unknown");
  native.owner = "a".repeat(64);
  native.allowed = false;
  assert.equal((await startChat(peer, action)).status, "unknown");
  assert.equal((await startChat(peer, { ...action, request: randomUUID() })).status, "unavailable");
  assert.deepEqual(
    calls("createChat").map((c) => c.params),
    [{ ...action, root: undefined }],
  );
});

test("each send checks the live thread once against the original verified directory", async (t) => {
  const { native, cfg, id, peer, calls } = await fixture(t);
  const send = (cwd) => sendToIdle(peer, id, randomUUID(), "fixture", cwd);
  assert.equal((await send(undefined)).status, "stale");
  assert.equal((await send("relative")).status, "stale");
  assert.equal(native.calls.length, 0);
  native.state = "notLoaded";
  assert.equal((await send(directory(join(cfg.home, "other")))).status, "stale");
  assert.equal(calls("thread/resume").length, 0);
  assert.equal(calls("turn/start").length, 0);
  native.calls.length = 0;
  native.state = "idle";
  assert.equal((await send(directory(cfg.home))).status, "ok");
  assert.equal(calls("thread/list").length, 1);
  assert.equal(calls("thread/read").length, 1);
  assert.equal(calls("turn/start").length, 1);
});

test("authorization is checked again after resume, even on Desktop builds without a scope", async (t) => {
  const { cfg, id, native, calls } = await fixture(t);
  native.state = "notLoaded";
  let checks = 0;
  const peer = writable(cfg, async () => ++checks === 1);
  const result = await sendToIdle(peer, id, randomUUID(), "fixture", directory(cfg.home));
  assert.equal(result.status, "unavailable");
  assert.equal(checks, 2);
  assert.equal(calls("projects").length, 0);
  assert.equal(calls("thread/resume").length, 1);
  assert.equal(calls("turn/start").length, 0);
});

test("never acknowledge a late send or creation for a different reader", async (t) => {
  const { native, peer, send, calls } = await fixture(t);
  const owner = native.owner;
  native.before = (method) => {
    if (method === "turn/start" || method === "createChat") native.owner = "b".repeat(64);
  };
  const request = randomUUID();
  assert.equal((await send(request)).status, "unknown");
  assert.equal((await send(request)).status, "unknown");
  native.owner = owner;
  const action = { kind: "createProjectlessChat", request: randomUUID(), text: "new" };
  assert.equal((await startChat(peer, action)).status, "unknown");
  assert.equal(calls("turn/start").length, 1);
  assert.equal(calls("createChat").length, 1);
  native.owner = owner;
  native.before = (method) => {
    if (method === "turn/start") native.allowed = false;
  };
  assert.equal((await send(randomUUID())).status, "unknown");
  assert.equal(calls("turn/start").length, 2);
});

test("settings cannot be read or changed across accounts even with identical IDs and revisions", async (t) => {
  const { cfg, id, native, calls, send } = await fixture(t);
  const tools = sessionTools(cfg);
  const scope = native.owner;
  const inspect = (section = "options") => tools.inspect(id, section, scope);
  const { menu } = await inspect();
  assert.deepEqual(
    calls("projects").map((c) => c.params),
    [{ readingScope: true }, { readingScope: true, readingScopeOnly: true }],
  );
  const action = {
    kind: "configure",
    id,
    revision: menu.revision,
    option: "permission",
    value: "read-only",
    confirmed: true,
  };
  const configure = () => tools.configure(action, async () => native.allowed, scope);
  const forbidden = { code: "forbidden" };
  native.owner = "b".repeat(64);
  await assert.rejects(inspect(), forbidden);
  await assert.rejects(configure(), forbidden);
  assert.equal(calls("permissionOptions").length, 1);
  native.owner = scope;
  native.access = "restricted";
  await assert.rejects(inspect(), forbidden);
  await assert.rejects(configure(), forbidden);
  assert.equal((await send(randomUUID())).status, "unavailable");
  assert.equal(calls("turn/start").length, 0);
  native.access = undefined;
  for (const [method, run] of [
    ["mcpStatus", () => inspect("mcp")],
    ["permissionOptions", inspect],
    ["permissionOptions", configure],
    ["changePermission", configure],
  ]) {
    native.owner = scope;
    native.before = (called) => {
      if (called === method) native.owner = "b".repeat(64);
    };
    await assert.rejects(run(), forbidden);
    assert.equal(calls("changePermission").length, method === "changePermission" ? 1 : 0);
  }
  native.owner = scope;
  native.before = undefined;
  assert.deepEqual(await configure(), { status: "ok" });
  assert.equal(calls("changePermission").length, 2);
  native.before = (method) => {
    if (method === "changePermission") native.allowed = false;
  };
  assert.deepEqual(await configure(), { status: "unknown" });
  assert.equal(calls("changePermission").length, 3);
});

test("older builds keep verified session settings without cross-owner reuse", async (t) => {
  const { cfg, id, native, calls } = await fixture(t);
  const tools = sessionTools(cfg);
  native.owner = undefined;
  const { menu } = await tools.inspect(id, "options");
  assert.equal(menu.permission.current, "default");
  assert.equal(calls("thread/list").length, 2);
  assert.equal(calls("thread/read").length, 2);
  assert.deepEqual(
    calls("projects").map((c) => c.params),
    [{ readingScope: true }],
  );
  native.owner = "a".repeat(64);
  await assert.rejects(tools.inspect(id, "options"), { code: "forbidden" });
  assert.equal(calls("permissionOptions").length, 1);
});
