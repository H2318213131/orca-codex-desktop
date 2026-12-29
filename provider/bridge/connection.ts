import { pageEndpoint } from "./endpoint.ts";
import { once } from "node:events";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { runProcess } from "./windows.ts";
import WebSocket from "ws";
import { unavailable, asRecord } from "./files.ts";
import { invokeDesktop, resolveDesktop } from "./page.ts";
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
export type DesktopPeer = { call: Call; close: () => void };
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
  function cdp(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) {
        reject(unavailable());
        return;
      }
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.get(id)?.(null);
        ws.terminate();
      }, 5000);
      pending.set(id, (value) => {
        clearTimeout(timer);
        pending.delete(id);
        const envelope = asRecord(value);
        const result = method === "Runtime.releaseObject" ? envelope : asRecord(envelope?.result);
        if (!result || envelope?.exceptionDetails) {
          reject(unavailable());
        } else {
          resolve(result);
        }
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  // Desktop can leave awaitPromise pending during module import. Poll an isolated
  // CDP handle instead. Re-reading the handle never replays a native request.
  async function settled(objectId: unknown, timeout = 15000) {
    if (typeof objectId !== "string") {
      throw unavailable();
    }
    const deadline = Date.now() + timeout;
    do {
      const result = await cdp("Runtime.callFunctionOn", {
        objectId,
        returnByValue: true,
        functionDeclaration: "function(){return this.status}",
      });
      const state = asRecord(result.value);
      if (state?.failed) {
        throw unavailable();
      }
      const value = asRecord(state?.value);
      if (value) {
        return value;
      }
      await delay(75);
    } while (Date.now() < deadline);
    throw unavailable();
  }
  try {
    const handle = await cdp("Runtime.evaluate", {
      expression: `(()=>{
      const target={status:{}};
      ${resolveDesktop}().then(client=>{target.client=client;target.status.value={ready:true}},()=>{target.status.failed=true});
      return target
    })()`,
    });
    const objectId = handle.objectId;
    await settled(objectId);
    const call: Call = async (method, params) => {
      if (!methods.includes(method)) {
        throw unavailable();
      }
      const result = await cdp("Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function(method,params){
          const status={};
          (${invokeDesktop})(this.client,method,params).then(value=>{status.value=value},()=>{status.failed=true});
          return {status}
        }`,
        arguments: [{ value: method }, { value: params }],
      });
      try {
        const timeout = method === "createChat" ? 90000 : 15000;
        return await settled(result.objectId, timeout);
      } finally {
        if (typeof result.objectId === "string") {
          void cdp("Runtime.releaseObject", { objectId: result.objectId }).catch(() =>
            ws.terminate(),
          );
        }
      }
    };
    return { call, close: () => ws.terminate(), connected: () => ws.readyState === WebSocket.OPEN };
  } catch {
    ws.terminate();
    throw unavailable();
  }
}

// Directory reads and sends share the same verified socket. Never retry a failed write.
type Connection = {
  key: string;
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
    void entry.opening.then(
      (peer) => peer.close(),
      () => undefined,
    );
  }
}

export async function acquireDesktopPeer(verifier: string, port: number): Promise<DesktopPeer> {
  const key = JSON.stringify([verifier, port]);
  if (current?.key !== key) {
    current = { key, opening: openPeer(verifier, port), users: 0 };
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
  let closed = false;
  const discard = (): void => {
    if (current === entry) {
      current = undefined;
    }
    if (!entry.users) {
      peer.close();
    }
  };
  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    entry.users--;
    if (!entry.users) {
      if (current !== entry) {
        peer.close();
      } else {
        entry.idle = setTimeout(discard, 10000);
      }
    }
  };
  if (!peer.connected()) {
    discard();
    close();
    throw unavailable();
  }
  return {
    close,
    async call(method, params) {
      if (closed) {
        throw unavailable();
      }
      try {
        return await peer.call(method, params);
      } catch (error) {
        discard();
        throw error;
      }
    },
  };
}
