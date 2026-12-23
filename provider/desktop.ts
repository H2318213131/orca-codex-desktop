// Built from the exact same source tree as the enhanced Orca host.
import { homedir } from "node:os";
import { join, isAbsolute, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { connect as connectSocket } from "node:net";
import {
  acquireDesktopPeer,
  openPeer,
  type DesktopPeer,
} from "../workspace/orca/src/main/ai-vault/local-codex-connection";
import { appendDesktopSides } from "../workspace/orca/src/main/ai-vault/local-codex-pinned-sides";
import { nativeActivity } from "../workspace/orca/src/main/ai-vault/local-codex-native-page";
import type { LocalCodexThread } from "../workspace/orca/src/shared/ai-vault/contracts/local-codex-history";
import { codexAgentTitle } from "../workspace/orca/src/shared/ai-vault/local-codex-active";
import {
  recentCodexThreads,
  recentRanges,
  defaultRecentRange,
  recentRangeLabel,
} from "../workspace/orca/src/shared/ai-vault/local-codex-recent";
import { localCodexRoot } from "../workspace/orca/src/shared/ai-vault/local-codex-workspace-draft";
import { desktopCatalog } from "../workspace/orca/src/main/ai-vault/local-codex-catalog";
import {
  directory,
  uuid,
  verify,
  checkedThread,
} from "../workspace/orca/src/main/ai-vault/local-codex-verified";
import { manageProject } from "../workspace/orca/src/main/ai-vault/local-codex-projects";
import { createDesktopSender } from "../workspace/orca/src/main/ai-vault/local-codex-send";
import { forkDesktopChat } from "../workspace/orca/src/main/ai-vault/local-codex-side-chat";
import { unhandledCodexCommand } from "../workspace/orca/src/shared/ai-vault/local-codex-commands";
import {
  createSkydiveChannel,
  launchHelper,
  openFromWorker,
} from "../workspace/orca/src/main/ai-vault/skydive-channel";

export function skydive(script: string, verifier: string) {
  return createSkydiveChannel({
    start: (session, valid) => launchHelper(script, "Worker", session, valid),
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

const title = (s: unknown) => (typeof s === "string" ? s.trim().slice(0, 112) : "");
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

function metrics(value: unknown) {
  const n = (num: unknown) =>
    typeof num === "number" && Number.isSafeInteger(num) && num >= 0 ? num : null;
  const data = value as
    | {
        used?: number;
        limit?: number;
        spent?: number;
        model?: string;
        details?: {
          usage?: {
            last?: {
              inputTokens?: number;
              outputTokens?: number;
              cachedInputTokens?: number;
              reasoningOutputTokens?: number;
            };
          };
        };
      }
    | undefined;
  const last = data?.details?.usage?.last;
  return {
    model: title(data?.model),
    used: n(data?.used),
    limit: n(data?.limit),
    spent: n(data?.spent),
    input: n(last?.inputTokens),
    output: n(last?.outputTokens),
    cached: n(last?.cachedInputTokens),
    reasoning: n(last?.reasoningOutputTokens),
  };
}

export function desktop(verifier: string, configuredHome = "") {
  const profile = process.env.ORCA_USER_DATA_PATH;
  if (process.platform !== "win32" || !profile || !isAbsolute(profile)) throw Error("unsupported");
  const custom = process.env.ORCA_CODEX_DESKTOP_ROOT || configuredHome.trim();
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
    const peer = await openPeer(verifier, port).catch(() => null);
    if (!peer) return "unverified";
    try {
      const index = await desktopCatalog(home).catch(() => null);
      if (!index) return "noIndex";
      return index.withProjects(await peer.call("projects", {})) ? "ready" : "incompatible";
    } catch {
      return "incompatible";
    } finally {
      peer.close();
    }
  }
  async function catalog(requested?: unknown) {
    const peer = await connect();
    try {
      const index = await desktopCatalog(home);
      const live = index?.withProjects(await peer.call("projects", {}));
      if (!index || !live) throw Error("offline");
      const verified: LocalCodexThread[] = [];
      for (let i = 0; i < index.rows.length; i += 80) {
        const batch = index.rows.slice(i, i + 80).filter((t) => uuid.test(t.id));
        if (!batch.length) continue;
        const listed = await peer.call("thread/list", {
          currentAccountOnly: true,
          includedThreadIds: batch.map((t) => t.id),
          archived: false,
          modelProviders: [],
          limit: 100,
        });
        if (!Array.isArray(listed.data)) throw Error("offline");
        for (const raw of listed.data) {
          const source = batch.find((r) => r.id === raw?.id);
          if (!source || raw.attachedToThreadId || raw.ephemeral) continue;
          try {
            const { status, updated } = checkedThread(source, raw);
            const row = live.place(source, source.native);
            verified.push({
              ...row,
              updated,
              title: title(raw.name) || title(row.title) || "未命名",
              activity: nativeActivity(status, null, updated),
            });
          } catch {
            /* Ignore stale or inaccessible rows. */
          }
        }
      }
      await appendDesktopSides(home, peer.call, verified, live.pinnedSides);
      const range = recentRanges.find((r) => r === requested) ?? defaultRecentRange;
      const recent = new Set(recentCodexThreads(verified, range).map((row) => row.id));
      const threads = verified.map((row) => {
        const state = row.activity?.state;
        return {
          id: row.id,
          title: title(codexAgentTitle(row)),
          project: title(row.project),
          group: row.group,
          pinned: !!row.pinned,
          updated: row.updated,
          recent: recent.has(row.id),
          state,
          active: state === "working" || state === "waiting" || state === "permission",
        };
      });
      threads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
      return {
        threads,
        recentLabel: recentRangeLabel(range, true),
        projects: live.projects
          .filter((p) => p.revision)
          .map((p) => ({ id: p.id, name: title(p.name), revision: p.revision })),
      };
    } finally {
      peer.close();
    }
  }
  async function read(id: string) {
    const peer = await connect();
    try {
      const { thread } = await verify(home, id, peer.call);
      const history = await peer.call("thread/items/list", {
        threadId: id,
        sortDirection: "desc",
        limit: 40,
      });
      if (!Array.isArray(history.data)) throw Error("offline");
      const messages: Array<{ user: boolean; text: string }> = [];
      let remaining = 7800;
      for (const { item } of history.data) {
        if (remaining <= 0 || messages.length >= 16) break;
        const user = item?.type === "userMessage";
        if (!user && item?.type !== "agentMessage") continue;
        const value = user
          ? (item.content ?? [])
              .map((p: { type: string; text?: string }) => (p.type === "text" ? p.text : "[附件]"))
              .join(" ")
          : item.text;
        if (typeof value !== "string" || !value.trim()) continue;
        const text = value.slice(0, remaining);
        messages.push({ user, text: text + (value.length > text.length ? "…" : "") });
        remaining -= text.length;
      }
      const sides =
        thread && !thread.attachedToThreadId && !thread.ephemeral && typeof thread.cwd === "string"
          ? await forkDesktopChat(cfg, peer.call, { kind: "sideChats", id }, thread.cwd).catch(
              () => null,
            )
          : null;
      const latest = await verify(home, id, peer.call);
      check(directory(latest.thread?.cwd) === directory(thread?.cwd));
      return {
        messages: messages.reverse(),
        usage: metrics(history.presentation),
        state: nativeActivity(latest.status, null, 0).state,
        partial:
          !!history.partial || !!history.nextCursor || remaining <= 0 || messages.length >= 16,
        active: latest.status.type === "active",
        sides: (sides?.sideChats ?? []).map((s) => ({ id: s.id, title: title(s.title) || "侧聊" })),
      };
    } finally {
      peer.close();
    }
  }
  async function send(id: string, text: string, allowed: () => Promise<boolean>) {
    check(uuid.test(id) && !unhandledCodexCommand(text));
    // Never silently steer a turn that started after the user opened the panel.
    const peer = await connect();
    try {
      const { thread, status } = await verify(home, id, peer.call);
      const cwd = directory(thread?.cwd);
      if (!cwd || !["idle", "notLoaded"].includes(String(status.type))) return { status: "busy" };
      const bound = createDesktopSender(home, cfg.receipts, writable(allowed), { cwd, startOnly: true });
      const state = await bound(id, randomUUID(), text);
      return { status: state === "started" ? "ok" : state, id };
    } finally {
      peer.close();
    }
  }
  async function start(project: { id: string; revision: string } | null, text: string, allowed: () => Promise<boolean>) {
    check(!unhandledCodexCommand(text));
    const body = { text, images: [], selection: null, request: randomUUID() };
    const result = await manageProject(
      project
        ? { kind: "createChat", ...body, id: project.id, revision: project.revision }
        : { kind: "createProjectlessChat", ...body },
      () => ({ ...cfg, connect: writable(allowed) }),
    );
    return { status: result.status, id: result.threadId };
  }
  return { diagnose, catalog, read, send, start };
}
