import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { desktopPageEndpoint } from "../provider/bridge/endpoint.ts";

test("detached windows and avatar overlays never become subscription targets", () => {
  const main = {
    type: "page",
    url: "app://-/index.html?main",
    webSocketDebuggerUrl: "ws://127.0.0.1:19643/devtools/page/main",
  };
  const panel = { ...main, url: "app://-/detached-window.html" };
  const avatar = { ...main, url: "app://-/index.html?initialRoute=%2Favatar-overlay" };
  assert.equal(desktopPageEndpoint([panel, main, avatar], 19643), main.webSocketDebuggerUrl);
  assert.throws(() => desktopPageEndpoint([panel, avatar], 19643));
  assert.throws(() => desktopPageEndpoint([main, { ...main, url: "app://-/" }], 19643));
});

// Replace only the external I/O edges. Both the CDP expressions and the shared peer are real.
const sockets = [];
const flush = () => new Promise(setImmediate);
export function connect() {
  const socket = Object.assign(new EventEmitter(), { localPort: 23456, destroy() {} });
  queueMicrotask(() => socket.emit("connect"));
  return socket;
}
export async function runProcess({ args }) {
  assert.deepEqual(args.slice(-4), ["-Port", "19643", "-ClientPort", "23456"]);
  return { code: 0, stdout: JSON.stringify({ pid: 1 }) };
}
export async function pageEndpoint() {
  return "synthetic";
}
export default class Desktop extends EventEmitter {
  static OPEN = 1;
  readyState = Desktop.OPEN;
  handles = new Map();
  listeners = new Set();
  requests = [];
  subscribing;
  constructor(endpoint, options) {
    super();
    assert.equal(endpoint, "synthetic");
    assert.equal(options.createConnection().localPort, 23456);
    sockets.push(this);
    queueMicrotask(() => this.emit("open"));
  }
  terminate() {
    this.readyState = 3;
    this.emit("close");
  }
  evaluate(expression) {
    const client = {
      sendRequest: async (method) => {
        this.requests.push(method);
        if (method === "thread/list") return { data: [] };
        throw Error("synthetic failure");
      },
      subscribe: ({ listener }) => {
        if (this.subscribing) return this.subscribing.promise;
        this.listeners.add(listener);
        return { [Symbol.dispose]: () => this.listeners.delete(listener) };
      },
    };
    const scope = { node: {}, get: () => ({ forHost: () => client }) };
    const runtime = {
      c: { tR6j: { exports: { p: {} } } },
      m: { tR6j: () => "AppServerManager RPC is unavailable" },
    };
    return Function(
      "load",
      "document",
      "window",
      "return " + expression.replace("import(script.src)", "load(script.src)"),
    )(
      async () => ({ __webpack_require__: runtime }),
      { scripts: [{ src: "app://-/assets/123.abc.js" }] },
      { __codexRoot: { _internalRoot: { current: { memoizedState: { memoizedState: scope } } } } },
    );
  }
  async send(frame) {
    const { id, method, params } = JSON.parse(frame);
    const reply = (result) => this.emit("message", JSON.stringify({ id, result }));
    if (method === "Runtime.releaseObject") {
      this.handles.delete(params.objectId);
      return reply({});
    }
    let result;
    if (method === "Runtime.evaluate") result = this.evaluate(params.expression);
    else {
      assert.equal(method, "Runtime.callFunctionOn");
      const invoke = Function("return (" + params.functionDeclaration + ")")();
      result = invoke.apply(
        this.handles.get(params.objectId),
        params.arguments?.map((a) => a.value),
      );
    }
    if (params.awaitPromise) result = await result;
    if (params.returnByValue) return reply({ result: { value: result } });
    const objectId = String(id);
    this.handles.set(objectId, result);
    reply({ result: { objectId } });
  }
}

test(
  "CDP runs subscriptions and isolated calls on one verified socket and retires broken peers",
  {
    skip: process.platform !== "win32",
  },
  async (t) => {
    const url = import.meta.resolve("../provider/bridge/connection.ts") + "?fixture";
    const edges = new Set(["node:net", "ws", "./endpoint.ts", "./windows.ts"]);
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL === url && edges.delete(specifier))
          return { url: import.meta.url, shortCircuit: true };
        return next(specifier, context);
      },
    });
    const api = await import(url).finally(() => hooks.deregister());
    assert.equal(edges.size, 0, "all I/O must be mocked before connecting");
    t.after(() => api.closeDesktopPeer());
    const acquire = (key = "test") => api.acquireDesktopPeer(key, 19643);
    const [a, b] = await Promise.all([acquire(), acquire()]);
    assert.equal(sockets.length, 1);
    const socket = sockets[0];
    const signal = new AbortController().signal;
    const id = randomUUID();
    const frames = [];
    const first = a.watch(id, signal, (event) => frames.push(event));
    const other = b.watch(id, signal, () => {});
    await flush();
    assert.equal(socket.listeners.size, 1);
    assert.deepEqual(frames, [{ kind: "ready" }]);
    await assert.rejects(b.call("thread/read", { threadId: id }), /unavailable/);
    assert.equal(a.retired.aborted, false);
    const c = await acquire();
    await c.call("thread/list", {});
    c.close();
    assert.equal(sockets.length, 1);
    assert.deepEqual(socket.requests, ["thread/read", "thread/list"]);
    assert.equal(socket.handles.size, 1);
    a.close();
    assert.equal(await first, "closed");
    assert.equal(socket.listeners.size, 1);
    const replacement = await acquire("other-verifier");
    assert.equal(await other, "disconnected");
    assert.equal(socket.listeners.size, 0);
    assert.equal(b.retired.aborted, true);
    b.close();
    assert.equal(sockets.length, 2);

    t.mock.timers.enable({ apis: ["setTimeout"] });
    const lost = replacement.watch(id, signal, () => {});
    await flush();
    const slow = await acquire("other-verifier");
    sockets[1].subscribing = Promise.withResolvers();
    const unsupported = slow.watch(randomUUID(), signal, () => assert.fail("late registration"));
    t.mock.timers.tick(6000);
    assert.equal(await unsupported, "unsupported");
    assert.equal(replacement.retired.aborted, false);
    slow.close();
    let released = 0;
    sockets[1].subscribing.resolve({
      [Symbol.dispose]() {
        released++;
      },
    });
    await flush();
    assert.equal(released, 1);
    assert.equal(sockets[1].readyState, Desktop.OPEN);
    sockets[1].terminate();
    assert.equal(await lost, "disconnected");
    assert.equal(replacement.retired.aborted, true);
    replacement.close();
    t.mock.timers.tick(60_000);
    await flush();
    t.mock.timers.tick(60_000);
    assert.equal(sockets[1].listeners.size, 0);
  },
);
