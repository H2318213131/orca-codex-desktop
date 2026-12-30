import { desktopReadingScope, type Call, type DesktopPeer } from "./connection.ts";
import type { Watch } from "./watch.ts";
import { appendDesktopSides, listSideChats, readBounded, sideGroup } from "./sides.ts";
import { desktopCatalog } from "./catalog.ts";
import { asRecord, unavailable } from "./files.ts";
import {
  checkedThread,
  checkScope,
  codexAgentTitle,
  defaultRecentRange,
  desktopSide,
  DesktopScopeChanged,
  directory,
  lastTurn,
  officialUnread,
  recentCodexThreads,
  recentRangeLabel,
  recentRanges,
  rememberDesktopSide,
  scopeOnly,
  uuid,
  verify,
  verifyReader,
  visibleActivity,
  type LocalCodexThread,
} from "./threads.ts";

type Row = Record<string, unknown>;
type Config = { home: string; connect: () => Promise<DesktopPeer> };
type Observe = (signal: AbortSignal, publish: Parameters<Watch>[2]) => ReturnType<Watch>;
type ReadOptions = {
  signal?: AbortSignal;
  readingScope?: string;
  expectedCwd?: string;
  cursor?: string;
  refresh?: boolean;
  pending?: boolean;
  onVerified?: (scope: string, observe: Observe) => Promise<void>;
};

const title = (s: unknown) => (typeof s === "string" ? s.trim().slice(0, 112) : "");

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

// Finish already issued reads on the shared peer, without starting any follow-ups on cancellation.
function readerCall(peer: DesktopPeer, signal?: AbortSignal): Call {
  return async (method, params) => {
    signal?.throwIfAborted();
    const result = await peer.call(method, params);
    signal?.throwIfAborted();
    return result;
  };
}

const withLayout = { readingScope: true, opening: true };

// Orca's listDesktopThreads, retaining the plugin's current-account-only filter.
// Never fall back to thread/read when Desktop did not list a local index entry.
async function listDesktopThreads(
  rows: readonly { id: string }[],
  call: Call,
  signal?: AbortSignal,
) {
  const found = new Map<string, Row>();
  const batches: string[][] = [];
  const ids = rows.map((row) => row.id).filter((id) => uuid.test(id));
  for (let i = 0; i < ids.length; i += 80) batches.push(ids.slice(i, i + 80));
  await readBounded(
    batches,
    4,
    Infinity,
    async (includedThreadIds) => {
      const listed = await call("thread/list", {
        currentAccountOnly: true,
        checkPendingAsync: true,
        includedThreadIds,
        modelProviders: [],
        archived: false,
        limit: 100,
      });
      if (!Array.isArray(listed.data)) throw unavailable();
      for (const raw of listed.data) {
        const row = asRecord(raw);
        if (typeof row?.id === "string" && includedThreadIds.includes(row.id)) {
          found.set(row.id, row);
        }
      }
    },
    signal,
  );
  return found;
}

// Project the entire bounded Desktop page before advancing its native cursor.
// A client receipt can be outside the visible text, or attached to a non-text message.
function projectPage(history: Row, turn: Row | null) {
  if (!Array.isArray(history.data)) throw unavailable();
  const messages: { user: boolean; text: string; id?: string; turnId?: string }[] = [];
  const deliveries: Record<string, "received" | "completed" | "failed" | "interrupted"> =
    Object.create(null);
  for (const raw of history.data.toReversed()) {
    const row = asRecord(raw);
    const item = asRecord(row?.item);
    if (!item || !row) continue;
    const user = item.type === "userMessage";
    if (!user && item.type !== "agentMessage") continue;
    const turnId = typeof row.turnId === "string" ? row.turnId : undefined;
    const id = typeof item.id === "string" ? item.id : undefined;
    if (user && id && turnId && typeof item.clientId === "string" && item.clientId) {
      const outcome = turn?.id === turnId ? turn.status : null;
      deliveries[item.clientId] =
        outcome === "completed" || outcome === "failed" || outcome === "interrupted"
          ? outcome
          : "received";
    }
    const text = user
      ? (Array.isArray(item.content) ? item.content : [])
          .map((part) =>
            part?.type === "text" ? (typeof part.text === "string" ? part.text : "") : "[附件]",
          )
          .join(" ")
      : item.text;
    if (typeof text === "string" && text.trim()) messages.push({ user, text, id, turnId });
  }
  return { messages, deliveries, usage: metrics(history.presentation) };
}

export function desktopReader({ home, connect }: Config) {
  // The initial read can release its lease while this panel continues observing. A new
  // connection must start with a new read, never with the old thread's authority.
  function observeDesktop(
    id: string,
    scope: string,
    check: Awaited<ReturnType<typeof verify>>["check"],
    retired: AbortSignal | undefined,
  ): Observe {
    return async (signal, publish) => {
      if (signal.aborted) return "closed";
      if (!retired) return "unsupported";
      if (retired.aborted) return "disconnected";
      const peer = await connect().catch(() => undefined);
      if (!peer) return signal.aborted ? "closed" : "disconnected";
      try {
        if (signal.aborted) return "closed";
        if (peer.retired !== retired || retired.aborted) return "disconnected";
        if (!peer.watch) return "unsupported";
        const call = readerCall(peer, signal);
        return await peer.watch(id, signal, async (event) => {
          if (signal.aborted || retired.aborted || event.queueOnly) return;
          if (event.kind === "ready" || event.streams?.length) {
            try {
              // Recheck the original path and attachment, then the account immediately
              // before releasing text. No turn or history request is needed here.
              check((await verify(home, id, call)).thread);
              await verifyReader(call, scope);
            } catch (error) {
              if (error instanceof DesktopScopeChanged || signal.aborted || retired.aborted) {
                throw error;
              }
              // A transient metadata failure must not expose text or drop a healthy listener.
              event = { kind: event.kind };
            }
          }
          if (!signal.aborted && !retired.aborted) await publish(event);
        });
      } catch (error) {
        if (signal.aborted) return "closed";
        return error instanceof DesktopScopeChanged ? "identity" : "disconnected";
      } finally {
        peer.close();
      }
    };
  }

  async function catalog(requested?: unknown, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const peer = await connect();
    try {
      signal?.throwIfAborted();
      const call = readerCall(peer, signal);
      const [index, projects] = await Promise.all([
        desktopCatalog(home),
        call("projects", { readingScope: true }),
      ]);
      const live = index?.withProjects(projects);
      if (!index || !live) throw unavailable();
      const readingScope = desktopReadingScope(projects);
      const found = await listDesktopThreads(index.rows, call, signal);
      const rows = await readBounded(
        index.rows,
        4,
        Infinity,
        async (source) => {
          const raw = found.get(source.id);
          if (!raw || raw.attachedToThreadId || raw.ephemeral) return;
          try {
            const { status, updated } = checkedThread(source, raw);
            const row = live.place(source, source.native);
            const inspect =
              status.type !== "systemError" &&
              (status.type === "active" ||
                raw.hasPendingAsync === true ||
                updated > Date.now() - 60000);
            const turn = inspect ? await lastTurn(call, row.id).catch(() => null) : null;
            return {
              ...row,
              updated,
              title: title(raw.name) || title(row.title) || "未命名",
              unread: officialUnread(raw),
              activity: visibleActivity(status, turn, updated, true),
            };
          } catch {
            // Stale or inaccessible directory entries cannot grant access.
            return undefined;
          }
        },
        signal,
      );
      const verified: LocalCodexThread[] = rows.filter((row) => row !== undefined);
      await appendDesktopSides(
        home,
        call,
        verified,
        live.pinnedSides,
        new Set(index.rows.map((row) => row.id)),
        signal,
      );
      checkScope(readingScope, await call("projects", scopeOnly));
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
          unread: row.unread,
          active: state === "working" || state === "waiting" || state === "permission",
        };
      });
      threads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
      return {
        threads,
        readingScope,
        recentLabel: recentRangeLabel(range, true),
        projects: live.projects
          .filter((p) => p.revision)
          .map((p) => ({ id: p.id, name: title(p.name), revision: p.revision })),
      };
    } finally {
      peer.close();
    }
  }

  async function read(id: string, options: ReadOptions = {}) {
    const { signal, cursor, refresh, pending } = options;
    signal?.throwIfAborted();
    if (!uuid.test(id)) throw unavailable();
    if (cursor !== undefined && (!options.readingScope || typeof cursor !== "string" || !cursor)) {
      throw new DesktopScopeChanged();
    }
    const peer = await connect();
    try {
      signal?.throwIfAborted();
      const call = readerCall(peer, signal);
      const opening = !cursor && !refresh && !desktopSide(home, id);
      const verifyPage = async (layout: boolean, prior?: { readingScope?: string }) => {
        // A new account can lose the old row before its identity check finishes.
        // Only report a retryable missing row after checking the reader.
        const [verified, owner] = await Promise.allSettled([
          verify(home, id, call),
          call("projects", layout ? withLayout : scopeOnly),
        ]);
        signal?.throwIfAborted();
        if (
          verified.status === "rejected" &&
          verified.reason instanceof DesktopScopeChanged &&
          verified.reason.reason !== "unlisted"
        )
          throw verified.reason;
        if (owner.status === "rejected") throw owner.reason;
        const readingScope = desktopReadingScope(owner.value);
        checkScope(
          prior ? prior.readingScope : (options.readingScope ?? readingScope),
          owner.value,
        );
        if (verified.status === "rejected") throw verified.reason;
        return { verified: verified.value, projects: owner.value, readingScope };
      };
      const first = await verifyPage(opening);
      const { verified: initial, projects, readingScope } = first;
      if (options.expectedCwd && options.expectedCwd !== directory(initial.thread?.cwd))
        throw new DesktopScopeChanged();
      if (readingScope && !cursor && !refresh) {
        await options.onVerified?.(
          readingScope,
          observeDesktop(id, readingScope, initial.check, peer.retired),
        );
        signal?.throwIfAborted();
      }
      const [history, turn, children] = await Promise.all([
        call("thread/items/list", {
          threadId: id,
          sortDirection: "desc",
          limit: cursor || pending ? 60 : 40,
          ...(cursor ? { cursor } : {}),
        }),
        cursor ? null : lastTurn(call, id).catch(() => null),
        opening ? listSideChats(call, initial, projects).catch(() => null) : null,
      ]);
      signal?.throwIfAborted();
      const { verified: latest, projects: owner } = await verifyPage(!!children, first);
      const { thread, status } = latest;
      initial.check(thread);
      const cwd = directory(thread?.cwd);
      if (!cwd) throw unavailable();
      const sides = [];
      const attached =
        children && sideGroup(latest, owner) === children.group ? children.sideChats : [];
      for (const child of attached) {
        try {
          rememberDesktopSide(child.id, { home, cwd, parent: id, persistent: true, tracked: true });
          sides.push({ id: child.id, title: title(child.title) || "侧聊" });
        } catch {
          // Ignore conflicting associations, never reassign a known child.
        }
      }
      const next = history.nextCursor;
      // Older Desktop builds cannot bind a continuation to a verified user and account.
      const nextCursor =
        readingScope && typeof next === "string" && next && next !== cursor ? next : undefined;
      // A turn may have ended (or a new one started) while the page was in flight.
      const sameTurnState =
        status.type === "active"
          ? turn?.status === "inProgress"
          : ["completed", "failed", "interrupted"].includes(String(turn?.status));
      const page = {
        ...projectPage(history, turn),
        latestTurnId:
          sameTurnState && typeof turn?.id === "string" && uuid.test(turn.id) ? turn.id : undefined,
        readingScope,
        // Keep the opening's verified directory in the Worker for a later explicit send.
        ...(!cursor && !refresh ? { verifiedCwd: cwd } : {}),
        nextCursor,
        partial: history.partial === true || (!!next && !nextCursor),
        state: visibleActivity(status, turn, 0, false).state,
        active: status.type === "active",
        unread: officialUnread(thread),
        sides,
      };
      // Desktop bounds the source rows. Reject malformed oversized envelopes intact,
      // leaving room for panel fields in Orca's 1 MiB request limit.
      if (Buffer.byteLength(JSON.stringify(page)) > 1024 * 1024 - 1024) throw unavailable();
      return page;
    } finally {
      peer.close();
    }
  }
  return { catalog, read };
}
