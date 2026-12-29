import { homedir } from "node:os";
import { sessionTools } from "./bridge/session.ts";
import { join, isAbsolute, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { connect as connectSocket } from "node:net";
import {
  acquireDesktopPeer,
  DesktopConnectionError,
  openPeer,
  type DesktopPeer,
} from "./bridge/connection.ts";
import { desktopReader } from "./bridge/reader.ts";
import { localCodexRoot, unhandledCodexCommand } from "./bridge/files.ts";
import { desktopCatalog } from "./bridge/catalog.ts";
import { directory, uuid, verify } from "./bridge/threads.ts";
import { sendToIdle, startChat } from "./bridge/send.ts";
import { createSkydiveChannel, launchHelper, openFromWorker } from "./bridge/skydive.ts";

export function skydive(script: string, verifier: string) {
  return createSkydiveChannel({
    start: (session, valid) => launchHelper(script, session, valid),
    open: async (valid) => {
      const peer = await openPeer(verifier, port);
      try {
        if (valid()) await openFromWorker(valid);
      } finally {
        peer.close();
      }
    },
  });
}

const check = (ok: unknown) => {
  if (!ok) throw Error("unavailable");
};
const port = 19643;

// Probe only the fixed local listener. The real connection must still pass the owner check.
function listening(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connectSocket({ host: "127.0.0.1", port, family: 4 });
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once("error", () => finish(false));
    socket.once("connect", () => finish(true));
    socket.setTimeout(1500, () => finish(false));
  });
}

export function desktop(verifier: string, configuredHome = "") {
  const profile = process.env.ORCA_USER_DATA_PATH;
  if (process.platform !== "win32" || !profile || !isAbsolute(profile)) throw Error("unsupported");
  const custom = configuredHome.trim();
  const path = localCodexRoot(custom || join(homedir(), ".codex"));
  if (!path || path.slice(2).includes(":")) throw Error("badHome");
  const home = resolve(path);
  const connect = () => acquireDesktopPeer(verifier, port);
  const cfg = { home, connect, receipts: join(profile, "codex-panel-receipts") };
  function writable(allowed: () => Promise<boolean>) {
    return async (): Promise<DesktopPeer> => {
      const peer = await connect();
      return {
        close: peer.close,
        async call(method, params) {
          if (method === "thread/resume" || method === "turn/start" || method === "createChat")
            check(await allowed());
          return peer.call(method, params);
        },
      };
    };
  }
  async function diagnose() {
    if (!(await listening())) return "noListener";
    let peer: DesktopPeer;
    try {
      peer = await connect();
    } catch (error) {
      return error instanceof DesktopConnectionError ? error.state : "unverified";
    }
    try {
      const index = await desktopCatalog(home).catch(() => null);
      if (!index) return "noIndex";
      if (!index.withProjects(await peer.call("projects", {}))) return "incompatible";
      const sample = index.rows.find((row) => uuid.test(row.id));
      if (sample) {
        const result = await peer.call("thread/list", {
          currentAccountOnly: true,
          includedThreadIds: [sample.id],
          archived: false,
          modelProviders: [],
          limit: 1,
        });
        if (!Array.isArray(result.data)) return "incompatible";
      }
      return "ready";
    } catch {
      return "incompatible";
    } finally {
      peer.close();
    }
  }
  const { catalog, read } = desktopReader(cfg);
  async function send(id: string, text: string, allowed: () => Promise<boolean>) {
    check(uuid.test(id) && !unhandledCodexCommand(text));
    // Never silently steer a turn that started after the user opened the panel.
    const peer = await connect();
    try {
      const { thread, status } = await verify(home, id, peer.call);
      const cwd = directory(thread?.cwd);
      if (!cwd || !["idle", "notLoaded"].includes(String(status.type))) return { status: "busy" };
      const result = await sendToIdle(
        { ...cfg, connect: writable(allowed) },
        id,
        randomUUID(),
        text,
        cwd,
      );
      return { status: result.status, id: result.threadId };
    } finally {
      peer.close();
    }
  }
  async function start(
    project: { id: string; revision: string } | null,
    text: string,
    allowed: () => Promise<boolean>,
  ) {
    check(!unhandledCodexCommand(text));
    const body = { text, request: randomUUID() };
    const result = await startChat(
      { ...cfg, connect: writable(allowed) },
      project
        ? { kind: "createChat", ...body, id: project.id, revision: project.revision }
        : { kind: "createProjectlessChat", ...body },
    );
    return { status: result.status, id: result.threadId };
  }
  return { diagnose, catalog, read, send, start, ...sessionTools(cfg) };
}
