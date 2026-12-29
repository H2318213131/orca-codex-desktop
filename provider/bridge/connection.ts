import { pageEndpoint } from "./endpoint.ts";
import { once } from "node:events";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { runProcess } from "./windows.ts";
import WebSocket from "ws";
import { unavailable, asRecord } from "./files.ts";
import { invokeDesktop, resolveDesktop } from "./page.ts";
import { desktopWatcher, type Watch } from "./watch.ts";
export type { DesktopChange } from "./watch.ts";

const methods = [
  "projects",
  "permissionOptions",
  "mcpStatus",
  "desktopQuota",
  "modelOptions",
  "setModel",
  "pin",
  "rename",
  "changePermission",
  "createChat",
  "thread/loaded/list",
  "thread/list",
  "thread/read",
  "thread/resume",
  "thread/turns/list",
  "thread/items/list",
  "turn/start",
] as const;
export type Call = (
  method: (typeof methods)[number],
  params: Record<string, unknown>,
) => Promise<Record<string, unknown>>;
export type DesktopPeer = {
  call: Call;
  close: () => void;
  watch?: Watch;
  readonly retired?: AbortSignal;
};

export function desktopReadingScope(result?: Record<string, unknown> | null) {
  const owner = result?.readingScope;
  return result?.status === "ok" && typeof owner === "string" && /^[a-f0-9]{64}$/.test(owner)
    ? owner
    : undefined;
}

export class DesktopConnectionError extends Error {
  readonly state: "incompatible" | "timeout";
  constructor(state: "incompatible" | "timeout") {
    super(state);
    this.state = state;
  }
}

// One failed request does not invalidate a shared, responsive Desktop renderer.
class DesktopRequestError extends Error {
  constructor() {
    super(unavailable().message);
  }
}
class DesktopRequestTimeout extends DesktopRequestError {}

export async function openPeer(verifier: string, port: number) {
  if (process.platform !== "win32" || port !== 19643) {
    throw unavailable();
  }
  const socket = connect({ host: "127.0.0.1", port, family: 4 });
  socket.on("error", () => {});
  try {
    await once(socket, "connect", { signal: AbortSignal.timeout(2000) });
    const proof = await runProcess({
      program: join(
        process.env.SystemRoot ?? "C:/Windows",
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        verifier,
        "-Port",
        String(port),
        "-ClientPort",
        String(socket.localPort),
      ],
      env: Object.fromEntries(
        Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "psmodulepath"),
      ),
      timeoutMs: 30000,
      maxOutputBytes: 4096,
    });
    if (proof.timedOut) throw new DesktopConnectionError("timeout");
    if (
      proof.code !== 0 ||
      proof.outputTruncated ||
      socket.destroyed ||
      !JSON.parse(proof.stdout).pid
    ) {
      throw unavailable();
    }
    const endpoint = await pageEndpoint(port);
    const ws = new WebSocket(endpoint, {
      createConnection: () => socket,
      followRedirects: false,
      handshakeTimeout: 4000,
      maxPayload: 2 * 1024 * 1024,
    });
    ws.on("error", () => {});
    await once(ws, "open");
    return await connectRenderer(ws).catch(() => {
      throw new DesktopConnectionError("incompatible");
    });
  } catch (error) {
    socket.destroy();
    if (error instanceof DesktopConnectionError) throw error;
    throw unavailable();
  }
}

async function connectRenderer(ws: WebSocket) {
  let sequence = 0;
  const pending = new Map<number, (value: unknown) => void>();
  ws.on("message", (data) => {
    try {
      const frame = asRecord(JSON.parse(data.toString()));
      if (typeof frame?.id === "number") {
        pending.get(frame.id)?.(frame.result);
      }
    } catch {
      ws.terminate();
    }
  });
  ws.once("close", () => {
    for (const finish of pending.values()) {
      finish(null);
    }
  });
  function cdp(
    method: string,
    params: Record<string, unknown>,
    mode?: "observer" | "stream",
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted || ws.readyState !== WebSocket.OPEN) {
        reject(unavailable());
        return;
      }
      const id = ++sequence;
      const cancel = () => pending.get(id)?.(null);
      // Only a registered watch cursor can park until a notification, explicit stop or socket close.
      const timer =
        mode === "stream"
          ? undefined
          : setTimeout(() => {
              cancel();
              if (mode !== "observer") {
                ws.terminate();
              }
            }, 5000);
      pending.set(id, (value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        pending.delete(id);
        const envelope = asRecord(value);
        const result = method === "Runtime.releaseObject" ? envelope : asRecord(envelope?.result);
        if (!result || envelope?.exceptionDetails) {
          reject(unavailable());
        } else {
          resolve(result);
        }
      });
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch {
        cancel();
      }
    });
  }
  // Desktop can leave awaitPromise pending during module import. Poll an isolated
  // CDP handle instead. Re-reading the handle never replays a native request.
  async function settled(objectId: unknown, timeout = 15000, quick = false) {
    if (typeof objectId !== "string") {
      throw unavailable();
    }
    const deadline = Date.now() + timeout;
    let wait = quick ? 2 : 75;
    do {
      const result = await cdp("Runtime.callFunctionOn", {
        objectId,
        returnByValue: true,
        functionDeclaration: "function(){return this.status}",
      });
      const state = asRecord(result.value);
      if (!state) {
        throw unavailable();
      }
      if (state.failed === true) {
        throw new DesktopRequestError();
      }
      const value = asRecord(state.value);
      if (value) {
        return value;
      }
      if ("value" in state) {
        throw new DesktopRequestError();
      }
      await delay(wait);
      wait = Math.min(75, wait * 3);
    } while (Date.now() < deadline);
    throw new DesktopRequestTimeout();
  }
  try {
    const handle = await cdp("Runtime.evaluate", {
      expression: `(()=>{
      const target={status:{},invoke:(${invokeDesktop})};
      ${resolveDesktop}().then(client=>{target.client=client;target.status.value={ready:true}},()=>{target.status.failed=true});
      return target
    })()`,
    });
    const objectId = handle.objectId;
    await settled(objectId);
    const watch = desktopWatcher(async (params, signal) => {
      const result = await cdp(
        "Runtime.callFunctionOn",
        {
          objectId,
          functionDeclaration: "function(params){return this.invoke(this.client,'watch',params)}",
          arguments: [{ value: params }],
          awaitPromise: true,
          returnByValue: true,
        },
        params.version && !params.stop ? "stream" : "observer",
        signal,
      );
      return asRecord(result.value) ?? { status: "unavailable" };
    });
    const call: Call = async (method, params) => {
      if (!methods.includes(method)) {
        throw unavailable();
      }
      const result = await cdp("Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function(method,params){
          const status={};
          this.invoke(this.client,method,params).then(value=>{status.value=value},()=>{status.failed=true});
          return {status}
        }`,
        arguments: [{ value: method }, { value: params }],
      });
      try {
        const timeout = method === "createChat" ? 90000 : 15000;
        return await settled(result.objectId, timeout, method !== "createChat");
      } finally {
        if (typeof result.objectId === "string") {
          void cdp("Runtime.releaseObject", { objectId: result.objectId }).catch(() =>
            ws.terminate(),
          );
        }
      }
    };
    return {
      call,
      watch,
      close: () => ws.terminate(),
      connected: () => ws.readyState === WebSocket.OPEN,
    };
  } catch {
    ws.terminate();
    throw unavailable();
  }
}

// Directory reads, subscriptions and sends share one verified socket. Never retry a failed write.
type Connection = {
  key: string;
  lifetime: AbortController;
  opening: ReturnType<typeof openPeer>;
  users: number;
  idle?: NodeJS.Timeout;
};
let current: Connection | undefined;

export function closeDesktopPeer() {
  const entry = current;
  current = undefined;
  if (entry) {
    clearTimeout(entry.idle);
    entry.lifetime.abort();
    void entry.opening.then(
      (peer) => peer.close(),
      () => undefined,
    );
  }
}

export async function acquireDesktopPeer(verifier: string, port: number): Promise<DesktopPeer> {
  const key = JSON.stringify([verifier, port]);
  if (current?.key !== key) {
    closeDesktopPeer();
    current = { key, opening: openPeer(verifier, port), users: 0, lifetime: new AbortController() };
  }
  const entry = current;
  clearTimeout(entry.idle);
  entry.users++;
  const peer = await entry.opening.catch((error) => {
    if (current === entry) {
      current = undefined;
    }
    throw error;
  });
  const lease = new AbortController();
  const discard = (): void => {
    if (current === entry) {
      current = undefined;
      entry.lifetime.abort();
    }
    if (!entry.users) {
      peer.close();
    }
  };
  const close = (): void => {
    if (lease.signal.aborted) {
      return;
    }
    lease.abort();
    entry.users--;
    if (!entry.users) {
      if (current !== entry) {
        peer.close();
      } else {
        entry.idle = setTimeout(discard, 10000);
      }
    }
  };
  const retired = entry.lifetime.signal;
  if (retired.aborted || !peer.connected()) {
    discard();
    close();
    throw unavailable();
  }
  return {
    close,
    retired,
    async watch(threadId, signal, publish) {
      const lifetime = AbortSignal.any([signal, lease.signal, retired]);
      const result = await peer.watch(threadId, lifetime, publish);
      if (signal.aborted || lease.signal.aborted) return "closed";
      // An unsupported or expired cursor does not break the other readers' connection.
      if (retired.aborted || !peer.connected()) {
        discard();
        return "disconnected";
      }
      return result;
    },
    async call(method, params) {
      if (lease.signal.aborted || retired.aborted) {
        throw unavailable();
      }
      try {
        const result = await peer.call(method, params);
        if (retired.aborted) throw unavailable();
        return result;
      } catch (error) {
        if (!peer.connected() || !(error instanceof DesktopRequestError)) discard();
        throw error;
      }
    },
  };
}
